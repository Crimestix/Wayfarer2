/**
 * Zeitleisten-Import (docs/zeitleiste.md § 2 bis 4): planen. Aus der gelesenen Datei und dem Stand der Welt entsteht ein
 * vollständiger Plan – eine Zeile je Eintrag, offene Fragen und alle Seiten, wie sie danach aussehen. Nichts wird hier
 * geschrieben; dieselbe Datei noch einmal ergibt keine Änderung.
 *
 * Dreiwege-Abgleich: Die Karte merkt sich die zuletzt importierten Werte (`TimelineItem.imported`). Übernommen wird nur,
 * was sich in der Datei seither geändert hat. Hat auch der Spielleiter daran geändert, entscheidet er; Vorgabe: seins.
 */
import { flagsFor } from './areas';
import { articleNodes, type LinkFinder } from './articleImport';
import { primaryEra, type CalendarDef } from './calendar';
import { excerpt, plainText } from './links';
import { displayTitle, isEmptyDoc, newPage } from './pages';
import { stripComments } from './pasteMarkdown';
import { normalize } from './search';
import { canonical, fnv1a } from './srdImport';
import { cardTimes, itemDates, sameDate, shownDates, UNTITLED, type FileProblem, type ImageKind, type ImportEntry, type TimelineFile } from './timelineFile';
import {
  addTimelineTab, cleanItem, formatItemWhen, newItem, timelineCalendar, updateTimeline,
  type ImportDate, type ImportedValues, type PageTimeline, type TimelineImage, type TimelineItem,
} from './timelineTab';
import { ancestors, buildTree, orderAfterLast, sectionOf, type TreeIndex } from './tree';
import type { DocNode, FieldRow, Page, SidebarBlock } from './types';

export { looksLikeTimeline, readTimelineFile, timelineForClaude, timelineToFile, type BannerImage, type FileProblem, type ImportEntry, type TimelineFile, type TimelineRead } from './timelineFile';
export { readTimelineZip, type TimelineArchive } from './timelineZip';

// ---------------------------------------------------------------- Schnittstelle

/** Womit ein Eintrag verbunden wird: eine vorhandene Seite, eine neue oder keine (nur die Karte). */
export type PageChoice = { kind: 'page'; id: string } | { kind: 'new' } | { kind: 'none' };
/** Wer recht behält, wenn Datei und Spielleiter dasselbe geändert haben. */
export type Side = 'mine' | 'file';
/** Wohin importiert wird: eine vorhandene Zeitleiste (`tabId` null = neuer Reiter dieser Seite) oder eine neue Seite. */
export type TargetChoice = { kind: 'tab'; pageId: string; tabId: string | null } | { kind: 'new' };

export interface ImportDecisions {
  /** Abgewählte Einträge (`id`). */
  skip?: ReadonlySet<string>;
  /** Antworten auf Fragen, je Eintrag. */
  pages?: Readonly<Record<string, PageChoice>>;
  /** Entscheidungen bei beidseitigen Änderungen: Eintrag → Schlüssel des Konflikts → Seite. */
  sides?: Readonly<Record<string, Readonly<Record<string, Side>>>>;
  target?: TargetChoice;
  /** Bilder, bei denen gefragt wird (`ImportBanner.offer`): `true` setzt oder ersetzt das Banner. */
  banners?: Readonly<Record<string, boolean>>;
}

export interface ImportWorld {
  pages: readonly Page[];
  calendar: CalendarDef | null;
  /** Die offene Zeitleiste – Ziel für Dateien ohne Kopf. */
  open?: { pageId: string; tabId: string } | null;
  /** Prüfsummen vorhandener Bilder (Datei → Prüfsumme), soweit bekannt: Dasselbe Bild wird nicht noch einmal angeboten. */
  imageHashes?: ReadonlyMap<string, string>;
}

export interface ImportEnv {
  now: number;
  makeId: () => string;
  /** Datei, unter der ein Bild aus dem ZIP gespeichert ist (nach Prüfsumme). Ohne sie steht ein Platzhalter in den Seiten. */
  imageFile?: (hash: string) => string | undefined;
}

export interface PageOption {
  id: string;
  title: string;
  /** Weg im Baum, leer ganz oben. */
  path: string;
  excerpt: string;
}

/**
 * `new`: Seite und Karte entstehen · `link`: Karte zu einer vorhandenen Seite · `overwrite`: vorhandener Text, Titel oder
 * Feld einer Seite wird ersetzt · `change`: früher Importiertes zieht nach · `conflict`: beide haben geändert ·
 * `same`: nichts zu tun · `question`: Antwort fehlt · `error`: geht so nicht.
 */
export type RowStatus = 'new' | 'link' | 'overwrite' | 'change' | 'conflict' | 'same' | 'question' | 'error';

export interface ImportChange {
  key: string;
  label: string;
  before: string;
  after: string;
}

export interface ImportConflict {
  key: string;
  label: string;
  mine: string;
  file: string;
  side: Side;
}

/** Das Bild eines Eintrags aus dem ZIP und was daraus wird. Ohne `on`, `offer` und `problem` ist es schon da. */
export interface ImportBanner {
  /** Weg wie am Eintrag. */
  path: string;
  /** Wird gesetzt. */
  on: boolean;
  /** Nur auf Wunsch: ein vorhandenes ersetzen, oder eins setzen, wo er es entfernt oder die Karte umgehängt hat. */
  offer: 'replace' | 'set' | null;
  /** Datei des jetzigen Banners. */
  before: string | null;
  /** Dieselbe Seite bekommt ihr Banner schon von diesem Eintrag. */
  from: ImportEntry | null;
  /** Dieser Eintrag setzt derselben Seite zuletzt ein anderes Bild – seins ist danach zu sehen. */
  by: ImportEntry | null;
  /** Warum es kein Bild gibt. */
  problem: string | null;
}

/** Ein Bild, das vor dem Schreiben gespeichert sein muss. */
export interface NeededImage {
  hash: string;
  path: string;
  kind: ImageKind;
  entry: ImportEntry;
}

export interface ImportRow {
  entry: ImportEntry;
  status: RowStatus;
  /** Status ohne die Antwort zum Banner: Ein Häkchen dort verschiebt die Zeile nicht. */
  home: RowStatus;
  selected: boolean;
  /** Gewählt und ohne offene Frage oder Fehler: kommt mit. */
  included: boolean;
  /** Datum, wie es auf der Karte stehen wird. */
  when: string;
  /** Vorhandene Seite, mit der der Eintrag verbunden wird. */
  page: { id: string; title: string } | null;
  /** Mögliche Seiten, wenn gefragt wird (auch bei `error` mit Angebot „leer anlegen“ – dann leer). */
  options: PageOption[];
  /** Darf „neue Seite“ / „ohne Seite“ angeboten werden? */
  offers: PageChoice['kind'][];
  /** Warum gefragt wird oder was nicht geht. */
  problem: string | null;
  changes: ImportChange[];
  conflicts: ImportConflict[];
  hints: string[];
  /** Karte oder Seite sind anders als in der Datei, weil der Spielleiter sie geändert hat. Nur bei `same` gerechnet. */
  own: boolean;
  banner: ImportBanner | null;
}

export interface ImportTarget {
  /** null, solange das Ziel offen ist. */
  pageId: string | null;
  tabId: string | null;
  pageTitle: string;
  tabName: string;
  newPage: boolean;
  newTab: boolean;
  /** Mehrere Seiten tragen den Namen: zur Auswahl. */
  options: PageOption[];
}

export interface TimelineImportPlan {
  target: ImportTarget;
  rows: ImportRow[];
  /** Hinweise zur ganzen Datei (Kalender, übergangene Felder). */
  notes: string[];
  /** Ziele von `[[…]]`, zu denen es keine Seite gibt – sie bleiben als Text stehen. */
  missing: string[];
  /** Geänderte und neue Seiten, fertig zum Schreiben; leer = nichts zu tun. */
  pages: Page[];
  /** Dieselben Seiten vorher (ohne die neuen). */
  before: Page[];
  /** Kennungen der angelegten Seiten. */
  created: string[];
  /** Kennungen der Karten, die neu sind oder sich ändern – zum Zeigen nach dem Import. */
  cards: string[];
  counts: Record<RowStatus, number>;
  /** Einträge, die etwas bewirken – die Zahl auf dem Knopf. */
  work: number;
  /** Banner, die gesetzt oder ersetzt werden – je Seite eins. */
  banners: number;
  images: NeededImage[];
  /** Vorhandene Banner, deren Prüfsumme noch fehlt (`ImportWorld.imageHashes`). */
  unknownImages: string[];
  /** Bilder, die fehlen oder sich nicht lesen lassen; ihre Einträge kommen trotzdem mit. */
  warnings: FileProblem[];
  /** Die Datei nennt Bilder, kam aber ohne ZIP: genau ein Satz. */
  bannerNote: string | null;
}

// ---------------------------------------------------------------- Hilfen

const nameKey = (s: string): string => normalize(s.trim().replace(/\s+/g, ' '));
export const docHash = (doc: DocNode): string => fnv1a(canonical(doc));
const textHash = (text: string): string => fnv1a(text.replace(/\r\n?/g, '\n').trim());
const alive = (p: Page | undefined): p is Page => p !== undefined && p.deletedAt === null;
const usable = (p: Page): boolean => p.deletedAt === null && !p.isTemplate;
const isNamed = (p: Page, name: string): boolean => [p.title, ...p.aliases].some((n) => nameKey(n) === nameKey(name));

function push<K, V>(m: Map<K, V[]>, k: K, v: V): void {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
}

/** Seiten nach Namen: der Titel geht vor, Zweitnamen zählen nur, wenn kein Titel passt. */
function nameIndex(pages: readonly Page[]): (name: string) => Page[] {
  const titles = new Map<string, Page[]>();
  const aliases = new Map<string, Page[]>();
  for (const p of pages) {
    if (!usable(p)) continue;
    push(titles, nameKey(p.title), p);
    for (const a of p.aliases) push(aliases, nameKey(a), p);
  }
  return (name) => {
    const k = nameKey(name);
    return k === '' ? [] : (titles.get(k) ?? aliases.get(k) ?? []);
  };
}

const option = (tree: TreeIndex, p: Page): PageOption => ({
  id: p.id,
  title: displayTitle(p),
  path: ancestors(tree, p.id).reverse().map(displayTitle).join(' / '),
  excerpt: excerpt(p.content, 120),
});

/** Markdown eines Eintrags als Seitentext; eine Überschrift, die nur den Titel wiederholt, fällt weg. */
function textToDoc(text: string, title: string, find: LinkFinder): DocNode {
  const lines = [...stripComments(text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n')).lines];
  while (lines.length && lines[0]!.trim() === '') lines.shift();
  const h1 = /^#\s+(.*?)\s*#*\s*$/.exec(lines[0] ?? '');
  if (h1 && nameKey((h1[1] ?? '').replace(/[*_]/g, '')) === nameKey(title)) lines.shift();
  const nodes = articleNodes(lines, find);
  if (nodes[nodes.length - 1]?.type !== 'paragraph') nodes.push({ type: 'paragraph' });
  return { type: 'doc', content: nodes };
}

function findField(blocks: readonly SidebarBlock[], name: string): FieldRow | null {
  const key = nameKey(name);
  for (const b of blocks) if (b.kind === 'fields') for (const r of b.rows) if (nameKey(r.name) === key) return r;
  return null;
}

/** Setzt eine Zeile der Seitenleiste; fehlt sie, kommt sie in den ersten Felder-Block, sonst in einen neuen. */
function setField(blocks: SidebarBlock[], name: string, value: string, makeId: () => string): SidebarBlock[] {
  const row = findField(blocks, name);
  if (row) return blocks.map((b) => (b.kind === 'fields' && b.rows.includes(row) ? { ...b, rows: b.rows.map((r) => (r === row ? { ...r, value } : r)) } : b));
  const fresh: FieldRow = { id: makeId(), name, value };
  const at = blocks.findIndex((b) => b.kind === 'fields');
  if (at < 0) return [...blocks, { id: makeId(), kind: 'fields', rows: [fresh] }];
  return blocks.map((b, i) => (i === at && b.kind === 'fields' ? { ...b, rows: [...b.rows, fresh] } : b));
}

// ---------------------------------------------------------------- Ziel

interface Target extends ImportTarget {
  page: Page | null;
  timeline: PageTimeline | null;
  /** An den Karten erkannt, heißt aber anders als in der Datei. */
  moved?: boolean;
}

/**
 * Zeitleisten, in denen Karten dieser Datei schon stehen, die mit den meisten zuerst. Eine gleiche Kennung allein reicht
 * nicht – „1“, „2“ … vergeben viele Dateien –, Titel oder Jahr müssen dazu passen, und das bei mindestens der Hälfte.
 */
function knownTimelines(file: TimelineFile, world: ImportWorld, cal: CalendarDef): { page: Page; tabId: string; hits: number }[] {
  const entries = new Map(file.entries.map((e) => [e.id, e]));
  const titles = new Map(world.pages.map((p) => [p.id, p.title]));
  const out: { page: Page; tabId: string; hits: number }[] = [];
  for (const page of world.pages) {
    if (page.deletedAt !== null) continue;
    for (const t of page.tabs) {
      let same = 0;
      let hits = 0;
      for (const i of t.timeline?.items ?? []) {
        const e = entries.get(i.importId ?? i.id);
        if (!e) continue;
        same++;
        const names = [i.title, i.imported?.title ?? '', titles.get(i.pageId ?? '') ?? ''].map(nameKey);
        const years = [i.imported?.start.year, itemDates(cal, i).start.year];
        if (names.includes(nameKey(e.title)) || years.includes(e.start.year)) hits++;
      }
      if (hits > 0 && hits * 2 >= same) out.push({ page, tabId: t.id, hits });
    }
  }
  return out.sort((a, b) => b.hits - a.hits);
}

function findTarget(file: TimelineFile, world: ImportWorld, named: (n: string) => Page[], tree: TreeIndex, cal: CalendarDef, choice: TargetChoice | undefined): Target {
  const open = world.open ? tree.get(world.open.pageId) : undefined;
  const openTab = alive(open) ? open.tabs.find((t) => t.id === world.open?.tabId && t.timeline) : undefined;
  const freshName = file.page ?? (file.title || 'Zeitleiste');
  const fresh = (options: PageOption[] = []): Target => ({
    pageId: null, tabId: null, page: null, timeline: null, pageTitle: freshName, tabName: file.tab ?? (file.title || 'Zeitleiste'), newPage: options.length === 0, newTab: true, options,
  });
  const on = (page: Page, tabId: string | null): Target => {
    const tab = page.tabs.find((t) => t.id === tabId && t.timeline);
    return {
      pageId: page.id, tabId: tab?.id ?? null, page, timeline: tab?.timeline ?? null,
      pageTitle: displayTitle(page), tabName: tab?.name ?? file.tab ?? (file.title || 'Zeitleiste'), newPage: false, newTab: !tab, options: [],
    };
  };
  const tabOf = (page: Page): string | null => {
    const tabs = page.tabs.filter((t) => t.timeline);
    const same = (name: string) => tabs.filter((t) => nameKey(t.name) === nameKey(name));
    if (file.tab !== null) {
      const hits = same(file.tab);
      return (hits.find((t) => t.id === openTab?.id) ?? hits[0])?.id ?? null;
    }
    return (tabs.find((t) => t.id === openTab?.id) ?? (file.title ? same(file.title)[0] : undefined) ?? tabs[0])?.id ?? null;
  };
  if (choice?.kind === 'new') return fresh();
  if (choice?.kind === 'tab') {
    const page = tree.get(choice.pageId);
    if (alive(page)) return on(page, choice.tabId);
  }
  // Einträge ohne Kopf meinen die offene Zeitleiste.
  if (file.bare && alive(open) && openTab) return on(open, openTab.id);
  const isNamedTarget = (p: Page, tabId: string) => file.page !== null && isNamed(p, file.page) && tabOf(p) === tabId;
  const known = knownTimelines(file, world, cal);
  const most = known.filter((k) => k.hits === known[0]?.hits);
  const home = most.find((k) => k.tabId === openTab?.id) ?? most.find((k) => isNamedTarget(k.page, k.tabId)) ?? most[0];
  if (home) return { ...on(home.page, home.tabId), moved: file.page !== null && !isNamedTarget(home.page, home.tabId) };
  if (file.page === null && alive(open) && openTab) return on(open, openTab.id);
  // Ohne „seite“ zählt eine Zeitleiste auf der Seite, die wie die Datei heißt.
  const hits = file.page === null ? named(file.title).filter((p) => p.tabs.some((t) => t.timeline)) : named(file.page);
  // Die offene Seite zählt auch als Vorlage – Vorlagen kennt die Suche nach Namen nicht.
  if (hits.length === 0) return file.page !== null && alive(open) && isNamed(open, file.page) ? on(open, tabOf(open)) : fresh();
  const pick = hits.length === 1 ? hits[0] : hits.find((p) => p.id === open?.id && openTab) ?? (() => {
    const withTab = hits.filter((p) => p.tabs.some((t) => t.timeline && (file.tab === null || nameKey(t.name) === nameKey(file.tab))));
    return withTab.length === 1 ? withTab[0] : undefined;
  })();
  return pick ? on(pick, tabOf(pick)) : fresh(hits.map((p) => option(tree, p)));
}

// ---------------------------------------------------------------- Zuordnen

interface Match {
  entry: ImportEntry;
  /** Vorhandene Karte. */
  card: TimelineItem | null;
  /** Über die Kennung gefunden (nicht über Seite oder Titel übernommen). */
  byId: boolean;
  page: Page | null;
  /** Kennung der anzulegenden Seite. */
  newId: string | null;
  /** Der Eintrag, der die gemeinte Seite gerade anlegt. */
  joins: Match | null;
  /** Gesuchter Seitentitel, zu dem es (noch) keine Seite gibt. */
  wanted: string | null;
  options: PageOption[];
  offers: PageChoice['kind'][];
  /** Offene Frage oder Fehler. */
  open: { status: 'question' | 'error'; text: string } | null;
  hints: string[];
}

function matchEntries(file: TimelineFile, target: Target, tree: TreeIndex, named: (n: string) => Page[], cal: CalendarDef, decisions: ImportDecisions, env: ImportEnv): Match[] {
  const items = target.timeline?.items ?? [];
  const byImport = new Map<string, TimelineItem>();
  for (const i of items) byImport.set(i.id, i);
  for (const i of items) if (i.importId !== undefined) byImport.set(i.importId, i);
  const free = freeCards(file, items, tree, cal);
  /** Seiten, deren Text oder Titel schon ein anderer Eintrag setzt. */
  const written = new Map<string, ImportEntry>();

  const resolve = (e: ImportEntry, m: Match): void => {
    const create = () => void (m.newId = env.makeId());
    const ask = (list: Page[], text: string) => {
      m.options = list.map((p) => option(tree, p));
      m.offers = ['page', 'new', 'none'];
      m.open = { status: 'question', text };
    };
    const choice = decisions.pages?.[e.id];
    if (choice?.kind === 'new') return create();
    if (choice?.kind === 'none') return;
    if (choice?.kind === 'page') {
      const p = tree.get(choice.id);
      if (alive(p)) {
        m.page = p;
        return;
      }
    }
    const several = (list: Page[], name: string) => ask(list, `„${name}“ gibt es ${list.length}-mal. Welche Seite ist gemeint?`);
    const card = m.card;
    const base = card?.imported;
    if (card) {
      const cur = card.pageId === null ? undefined : tree.get(card.pageId);
      if (alive(cur)) {
        m.page = cur;
        const moved = e.action === 'verknuepfen' && e.page !== null && !isNamed(cur, e.page) && (base?.page == null || nameKey(base.page) !== nameKey(e.page));
        if (!moved) return;
        const hits = named(e.page as string);
        if (hits.length === 1) m.page = hits[0] as Page;
        else if (hits.length > 1) several(hits, e.page as string);
        else m.hints.push(`Die Seite „${e.page}“ gibt es nicht – die Karte bleibt bei „${displayTitle(cur)}“.`);
        return;
      }
      if (card.pageId !== null) {
        m.hints.push('Ihre Seite liegt im Papierkorb oder ist gelöscht – nur die Karte wird abgeglichen.');
        return;
      }
      if (base && base.pageId !== null) {
        m.hints.push('Du hast die Karte von ihrer Seite gelöst – das bleibt so.');
        return;
      }
      // „Nur die Karte“ gilt weiter, solange die Datei nichts Neues zur Seite sagt.
      if (base && e.action === 'verknuepfen' && (e.page === null || (base.page !== null && nameKey(base.page) === nameKey(e.page)))) return;
      if (base && e.action !== 'verknuepfen' && (e.text === null || base.text === textHash(e.text))) return;
      if (!base && e.action === 'verknuepfen' && e.page === null) return;
    }
    const twinCards = free.named(e);
    const choose = (hits: Page[], name: string): boolean => {
      if (hits.length === 0) return false;
      // Eine von Hand angelegte Karte gleichen Namens im selben Jahr zeigt, welche Seite gemeint ist.
      const hinted = hits.filter((p) => twinCards.some((i) => i.pageId === p.id));
      const pick = hits.length === 1 ? hits[0] : hinted.length === 1 ? hinted[0] : undefined;
      if (pick) m.page = pick;
      else several(hits, name);
      return true;
    };
    if (e.page !== null && choose(named(e.page), e.page)) return;
    // Der Titel allein meint nie die Seite der Zeitleiste selbst und keine, die schon ein anderer Eintrag beschreibt.
    const byTitle = named(e.title).filter((p) => p.id !== target.pageId && !(e.action !== 'verknuepfen' && written.has(p.id)));
    if (choose(byTitle, e.title)) return;
    if (e.action === 'verknuepfen') {
      m.wanted = e.page ?? e.title;
      m.open = { status: 'error', text: `Die Seite „${m.wanted}“ gibt es nicht.` };
      m.offers = ['new', 'none', 'page'];
      return;
    }
    const linked = twinCards.map((i) => tree.get(i.pageId ?? '')).filter(alive);
    if (linked.length > 0 && e.action === 'neu') return ask(linked, `Die Karte „${e.title}“ gibt es schon, verbunden mit „${displayTitle(linked[0] as Page)}“. Soll es dabei bleiben?`);
    if (e.page !== null) m.hints.push(`Die Seite „${e.page}“ gibt es nicht – sie wird neu angelegt.`);
    create();
  };

  const out = file.entries.map((entry): Match => {
    const card = byImport.get(entry.id) ?? null;
    return { entry, card, byId: card !== null, page: null, newId: null, joins: null, wanted: null, options: [], offers: [], open: null, hints: [] };
  });
  // Wer seine Seite schon hat, geht vor; Abgewähltes nimmt keinem anderen die Seite.
  for (const m of [...out.filter((x) => x.card), ...out.filter((x) => !x.card)]) {
    const { entry } = m;
    resolve(entry, m);
    if (!m.page || entry.action === 'verknuepfen' || m.open !== null || decisions.skip?.has(entry.id)) continue;
    const other = written.get(m.page.id);
    if (other !== undefined && (entry.action === 'aktualisieren' || entry.text !== null)) {
      m.open = { status: 'error', text: `Die Seite „${displayTitle(m.page)}“ beschreibt schon Eintrag ${other.n} „${other.title}“. Wähle ihn ab, dann gilt dieser hier.` };
      m.offers = ['new', 'page'];
    } else written.set(m.page.id, entry);
  }
  return out;
}

/** Karten, die noch keinem Eintrag gehören: von Hand angelegt oder mit einer Kennung, die in der Datei nicht vorkommt. */
function freeCards(file: TimelineFile, items: readonly TimelineItem[], tree: TreeIndex, cal: CalendarDef): { onPage: (id: string) => TimelineItem[]; named: (e: ImportEntry) => TimelineItem[]; year: (i: TimelineItem) => number | undefined } {
  const ids = new Set(file.entries.map((e) => e.id));
  const free = items.filter((i) => !ids.has(i.importId ?? i.id) && !ids.has(i.id));
  const years = new Map(free.map((i) => [i.id, itemDates(cal, i).start.year]));
  const byPage = new Map<string, TimelineItem[]>();
  const byName = new Map<string, TimelineItem[]>();
  for (const i of free) {
    if (i.pageId !== null) push(byPage, i.pageId, i);
    push(byName, `${years.get(i.id)}|${nameKey(i.title || tree.get(i.pageId ?? '')?.title || '')}`, i);
  }
  return {
    onPage: (id) => byPage.get(id) ?? [],
    named: (e) => byName.get(`${e.start.year}|${nameKey(e.title)}`) ?? [],
    year: (i) => years.get(i.id),
  };
}

/** „verknuepfen“ meint oft eine Seite, die dieselbe Datei erst anlegt oder umbenennt: Sie wird geteilt, nicht verdoppelt. */
function joinNewPages(matches: readonly Match[], skip: ReadonlySet<string> | undefined): void {
  const coming = new Map<string, Match>();
  for (const m of matches) {
    const names = m.newId && m.entry.action !== 'verknuepfen' ? [m.entry.title] : m.page && m.entry.action === 'aktualisieren' ? [m.entry.title, m.entry.page ?? ''] : m.entry.action === 'neu' ? [m.entry.title] : [];
    for (const name of names) if (name !== '' && !coming.has(nameKey(name))) coming.set(nameKey(name), m);
  }
  for (const m of matches) {
    const from = m.wanted === null ? undefined : coming.get(nameKey(m.wanted));
    if (!from) continue;
    const title = `Die Seite „${m.wanted}“ legt Eintrag ${from.entry.n} ${from.page ? 'fest' : 'an'}`;
    if (skip?.has(from.entry.id)) m.open = { status: 'error', text: `${title}, und der ist abgewählt.` };
    else if (from.open) m.open = { status: 'error', text: `${title}, und der ist noch offen.` };
    else {
      m.open = null;
      m.offers = [];
      if (from.page) m.page = from.page;
      else m.joins = from;
    }
  }
}

/**
 * Karten von Hand übernehmen statt verdoppeln – aber nur, wenn sie dasselbe Ereignis meinen: gleicher Titel, oder im
 * selben Jahr an derselben Seite ohne eigenen Titel. Zwei Ereignisse an einer Seite sind zwei Karten.
 */
function adoptCards(file: TimelineFile, target: Target, matches: readonly Match[], tree: TreeIndex, cal: CalendarDef): void {
  const free = freeCards(file, target.timeline?.items ?? [], tree, cal);
  const taken = new Set<string>();
  const perPage = new Map<string, number>();
  for (const m of matches) if (m.page) perPage.set(m.page.id, (perPage.get(m.page.id) ?? 0) + 1);
  for (const m of matches) {
    if (m.card || m.open) continue;
    const pageId = m.page?.id ?? null;
    const byHand = pageId === null ? [] : free.onPage(pageId).filter((i) => i.importId === undefined && !taken.has(i.id));
    const shownTitle = (i: TimelineItem) => nameKey(i.title || m.page?.title || '');
    const byName = free.named(m.entry).filter((i) => !taken.has(i.id) && (i.pageId === null || pageId === null || i.pageId === pageId));
    const untitled = byHand.find((i) => free.year(i) === m.entry.start.year && shownTitle(i) === nameKey(m.page?.title ?? ''));
    const moved = perPage.get(pageId ?? '') === 1 ? byHand.filter((i) => shownTitle(i) === nameKey(m.entry.title)) : [];
    const card = byName.find((i) => i.pageId === pageId) ?? byName[0] ?? untitled ?? (moved.length === 1 ? moved[0] : undefined);
    if (!card) continue;
    taken.add(card.id);
    m.card = card;
  }
}

// ---------------------------------------------------------------- Banner

interface BannerWork {
  row: ImportBanner;
  /** null = das Bild fehlt oder ist unlesbar. */
  image: { hash: string; file: string } | null;
  /** Seite oder Karte zeigen genau dieses Bild schon. */
  same: boolean;
  /** Seite, um die es geht; null = die Karte trägt das Bild selbst. */
  pageId: string | null;
}

/**
 * Entscheidet je Eintrag, was mit seinem Bild geschieht (§ 10): Ein vorhandenes Banner bleibt, ein entferntes bleibt weg,
 * beides nur auf Wunsch anders. Von selbst kommt nur ein Bild, das hier noch nie da war. Wer seine Seite selbst beschreibt, geht vor dem, der sie nur verknüpft.
 */
function planBanners(file: TimelineFile, matches: readonly Match[], world: ImportWorld, decisions: ImportDecisions, env: ImportEnv, included: (m: Match) => boolean): { works: Map<string, BannerWork>; pages: Map<string, string>; count: number; images: NeededImage[]; unknown: string[] } {
  const works = new Map<string, BannerWork>();
  const coming = new Map<string, { entry: ImportEntry; hash: string; file: string }>();
  const images = new Map<string, NeededImage>();
  const unknown = new Set<string>();
  const linksOnly = (m: Match) => Number(m.entry.action === 'verknuepfen');
  for (const m of file.images ? [...matches].sort((a, b) => linksOnly(a) - linksOnly(b)) : []) {
    const { entry, card } = m;
    const path = entry.banner;
    const pageId = m.newId ?? m.joins?.newId ?? m.page?.id ?? null;
    // Liegt die Seite der Karte im Papierkorb, gibt es nichts, was das Bild tragen könnte.
    if (path === null || m.open || (pageId === null && (card?.pageId ?? null) !== null)) continue;
    const found = file.images?.get(path);
    if (!found?.ok) {
      works.set(entry.id, { row: { path, on: false, offer: null, before: null, from: null, by: null, problem: found?.problem ?? `Das Bild „${path}“ fehlt im ZIP.` }, image: null, same: false, pageId });
      continue;
    }
    const took = card?.imported?.banner;
    // Hat die Karte hier schon einmal ein Bild bekommen oder angeboten bekommen? Hängt die Datei sie an eine andere Seite, fängt es neu an.
    const seen = card !== null && card.pageId === pageId && (took !== undefined || card.imported?.offered === true);
    const other = pageId === null ? undefined : coming.get(pageId);
    const own = pageId === null ? (card?.image?.source === 'file' ? card.image.name : null) : (m.page?.banner?.file ?? null);
    const known = own === null ? undefined : took?.file === own ? took.hash : world.imageHashes?.get(own);
    if (own !== null && known === undefined) unknown.add(own);
    const same = (other ? other.hash : known) === found.hash;
    const row: ImportBanner = { path, on: false, offer: null, before: own, from: other?.entry ?? null, by: null, problem: null };
    const image = { hash: found.hash, file: other?.hash === found.hash ? other.file : known === found.hash && own !== null ? own : (env.imageFile?.(found.hash) ?? `zip:${found.hash}`) };
    works.set(entry.id, { row, image, same, pageId });
    if (same) continue;
    if (other || own !== null) {
      // Ein eigenes Bild einer Karte ohne Seite gehört dem Spielleiter.
      if (pageId === null && took?.file !== own) continue;
      row.offer = 'replace';
    } else if (seen) row.offer = 'set';
    row.on = row.offer === null || decisions.banners?.[entry.id] === true;
    if (!row.on || !included(m)) continue;
    if (!images.has(found.hash)) images.set(found.hash, { hash: found.hash, path, kind: found.kind, entry });
    if (pageId !== null) coming.set(pageId, { entry, ...image });
  }
  // Je Seite zählt das letzte Bild. Was es verdrängt, kommt nicht an; ist es schon ihr Banner, gibt es nichts zu tun.
  const used = new Set<string>();
  const pages = new Map<string, string>();
  const before = new Map(matches.flatMap((m) => (m.page?.banner ? [[m.page.id, m.page.banner.file] as const] : [])));
  for (const [id, c] of coming) {
    if (before.get(id) === c.file) continue;
    pages.set(id, c.file);
    used.add(c.hash);
  }
  let count = pages.size;
  for (const m of matches) {
    const w = works.get(m.entry.id);
    if (!w?.image) continue;
    if (w.pageId === null) {
      if (!w.row.on || !included(m)) continue;
      used.add(w.image.hash);
      count++;
      continue;
    }
    const last = coming.get(w.pageId);
    if (!last) continue;
    w.same = w.image.hash === last.hash;
    if (!w.same) w.row.by = last.entry;
    if (!w.same || !pages.has(w.pageId)) w.row.on = false;
  }
  return { works, pages, count, images: [...images.values()].filter((i) => used.has(i.hash)), unknown: [...unknown] };
}

// ---------------------------------------------------------------- Plan

const LABELS: Record<string, string> = { title: 'Titel', era: 'Zeitalter', when: 'Datum', place: 'Ort', order: 'Reihenfolge', pageId: 'Seite', pageTitle: 'Seitentitel', text: 'Text', banner: 'Banner', image: 'Bild' };
const labelOf = (key: string): string => (key.startsWith('field:') ? key.slice(6) : (LABELS[key] ?? key));

interface RowWork {
  row: ImportRow;
  card: TimelineItem | null;
  /** Nur die Merkwerte ändern sich – wird nur mitgeschrieben, wenn es sonst etwas zu tun gibt. */
  silent: boolean;
}

function calendarNotes(file: TimelineFile, calendar: CalendarDef | null, cal: CalendarDef): string[] {
  const out: string[] = [];
  if (calendar === null || calendar.months.length === 0) out.push('Deine Welt hat noch keinen Kalender – gerechnet wird mit dem gregorianischen.');
  const c = file.calendar;
  if (!c) return out;
  const own = cal.months.map((m) => m.name.trim());
  if (c.months.length > 0 && c.months.length !== own.length) out.push(`Die Datei kennt ${c.months.length} Monate, dein Kalender ${own.length}. Es zählt die Nummer des Monats.`);
  else {
    const other = c.months.flatMap((n, i) => (nameKey(n) === nameKey(own[i] ?? '') ? [] : [`${i + 1}. „${n}“ statt „${own[i] ?? ''}“`]));
    if (other.length) out.push(`Monate heißen in der Datei anders: ${other.slice(0, 3).join(', ')}${other.length > 3 ? ` und ${other.length - 3} weitere` : ''}. Es zählt die Nummer des Monats.`);
  }
  const era = primaryEra(cal).label.trim();
  if (c.era !== '' && nameKey(c.era) !== nameKey(era)) out.push(`Die Datei zählt in „${c.era}“, dein Kalender ${era ? `in „${era}“` : 'ohne Kürzel'}. Die Jahreszahlen werden übernommen, wie sie dastehen.`);
  return out;
}

const unreadable = (e: unknown): string => (e instanceof RangeError ? 'Der Text ist zu tief verschachtelt.' : `Der Text lässt sich nicht lesen: ${e instanceof Error ? e.message : String(e)}`);

/** Bausteine und Bilder im Text einer Seite – alles, was die Vorschau als Text nicht zeigen kann. */
const isBlock = (n: DocNode): boolean => n.type === 'wwBlock' || n.type === 'image' || n.type === 'scale';
const blockCount = (doc: DocNode): number => (isBlock(doc) ? 1 : 0) + (doc.content ?? []).reduce((sum, c) => sum + blockCount(c), 0);

/** Plant den ganzen Import. Rein; `makeId` darf bei jedem Aufruf neue Kennungen liefern. */
export function planTimelineImport(file: TimelineFile, world: ImportWorld, decisions: ImportDecisions, env: ImportEnv): TimelineImportPlan {
  const broken = new Map<string, string>();
  for (;;) {
    const known = broken.size;
    const plan = planOnce(file, world, decisions, env, broken);
    // Ein unlesbarer Text fällt erst beim Umwandeln auf. Dann noch einmal ohne ihn – sonst hingen Verweise auf seine Seite in der Luft.
    if (broken.size === known) return plan;
  }
}

/** `broken`: Einträge, die sich nicht umwandeln lassen, mit dem Grund; neu Gefundene kommen dazu. */
function planOnce(file: TimelineFile, world: ImportWorld, decisions: ImportDecisions, env: ImportEnv, broken: Map<string, string>): TimelineImportPlan {
  const cal = timelineCalendar(world.calendar);
  const tree = buildTree(world.pages);
  const named = nameIndex(world.pages);
  const target = findTarget(file, world, named, tree, cal, decisions.target);
  const ready = target.options.length === 0;
  const matches = matchEntries(file, target, tree, named, cal, decisions, env);
  const selected = (e: ImportEntry) => !decisions.skip?.has(e.id);
  const times = new Map(file.entries.map((e) => [e.id, cardTimes(cal, e.start, e.end)]));
  for (const m of matches) {
    const t = times.get(m.entry.id);
    const text = typeof t === 'string' ? t : broken.get(m.entry.id);
    if (text !== undefined) {
      m.open = { status: 'error', text };
      m.options = [];
      m.offers = [];
      m.wanted = null;
    }
  }
  joinNewPages(matches, decisions.skip);
  adoptCards(file, target, matches, tree, cal);
  const included = (m: Match) => ready && m.open === null && selected(m.entry);

  const targetId = target.pageId ?? env.makeId();
  const tabId = target.tabId ?? env.makeId();
  const original = new Map(world.pages.map((p) => [p.id, p]));
  const work = new Map<string, Page>();
  const now = (id: string): Page | undefined => work.get(id) ?? original.get(id);

  /** Seite und Banner, wie Importe sie gesetzt haben – auch über die Karte eines anderen Eintrags. */
  const given = new Set((target.timeline?.items ?? []).flatMap((i) => (i.imported?.banner ? [`${i.imported.pageId}|${i.imported.banner.file}`] : [])));
  const banners = planBanners(file, matches, world, decisions, env, included);

  // ── Verweise: Was gerade kommt oder umbenannt wird, geht vor; dann, was es gibt; dann alte und andere Namen. ──
  const names = new Map<string, string>();
  const titles = new Map<string, string>();
  const know = (name: string | null, id: string) => {
    const k = nameKey(name ?? '');
    if (k !== '' && !names.has(k)) names.set(k, id);
  };
  for (const m of matches) {
    if (!included(m)) continue;
    if (m.newId) {
      const title = m.entry.action === 'verknuepfen' ? (m.entry.page ?? m.entry.title) : m.entry.title;
      know(title, m.newId);
      titles.set(m.newId, title);
    } else if (m.page && m.entry.action === 'aktualisieren') know(m.entry.title, m.page.id);
  }
  for (const p of world.pages) if (usable(p)) know(p.title, p.id);
  for (const m of matches) if (m.page) know(m.entry.page, m.page.id);
  for (const p of world.pages) if (usable(p)) for (const a of p.aliases) know(a, p.id);
  for (const m of matches) if (m.page && included(m)) know(m.entry.title, m.page.id);
  const missing = new Set<string>();
  const find: LinkFinder = (wanted) => {
    const id = names.get(nameKey(wanted));
    if (id === undefined) {
      missing.add(wanted);
      return null;
    }
    return { id, title: titles.get(id) ?? now(id)?.title ?? wanted };
  };

  // ── Seite und Karte je Eintrag ──
  const docs = new Map<string, DocNode>();
  const works = new Map<string, RowWork>();
  const pageChanges = (m: Match, row: ImportRow, next: ImportedValues): void => {
    const e = m.entry;
    const base = m.card?.imported;
    const id = m.page?.id;
    const page = id === undefined ? undefined : now(id);
    if (!page) return;
    if (e.action === 'verknuepfen') {
      if (e.text !== null || e.fields.length > 0) row.hints.push('Text und Felder kommen nicht mit: Beim Verknüpfen bleibt die Seite, wie sie ist.');
      return;
    }
    let out = page;
    const differs = (key: string, before: string, after: string, conflict: boolean, apply: () => void, overwrites: boolean) => {
      const side = conflict ? (decisions.sides?.[e.id]?.[key] ?? 'mine') : 'file';
      if (conflict) row.conflicts.push({ key, label: labelOf(key), mine: before, file: after, side });
      if (side === 'mine') return;
      if (!conflict) row.changes.push({ key, label: labelOf(key), before, after });
      if (overwrites && row.status !== 'conflict') row.status = 'overwrite';
      apply();
    };
    // Titel
    if ((e.action === 'aktualisieren' || base?.made) && base?.named !== e.title) {
      if (page.title !== e.title) {
        differs('pageTitle', page.title, e.title, base?.named !== undefined && page.title !== base.named, () => void (out = { ...out, title: e.title }), base?.named === undefined);
      }
      next.named = e.title;
    }
    // Text
    if (e.text !== null) {
      const h = textHash(e.text);
      const neverWritten = base?.doc === undefined;
      if (base?.text !== h || (e.action === 'aktualisieren' && neverWritten)) {
        const doc = textToDoc(e.text, e.title, find);
        const cur = docHash(page.content);
        const fresh = docHash(doc);
        if (fresh === cur) next.doc = fresh;
        else {
          const empty = isEmptyDoc(page.content);
          const untouched = base?.doc === cur;
          const own = !empty && !untouched && !(e.action === 'aktualisieren' && neverWritten);
          const lost = blockCount(page.content);
          if (lost > 0) {
            const what = lost === 1 ? 'steht 1 Baustein oder Bild' : `stehen ${number(lost)} Bausteine oder Bilder`;
            row.hints.push(own ? `In deinem Text ${what}. Mit „Datei“ ${lost === 1 ? 'fällt es' : 'fallen sie'} weg.` : `Im alten Text ${what}. ${lost === 1 ? 'Es fällt' : 'Sie fallen'} mit weg.`);
          }
          differs('text', plainText(page.content), plainText(doc), own, () => {
            out = { ...out, content: doc };
            next.doc = fresh;
          }, !empty && !untouched);
        }
      }
    }
    // Felder
    for (const [name, value] of e.fields) {
      const was = base?.fields?.[name];
      if (was === value) continue;
      const cur = findField(out.blocks, name)?.value.trim() ?? null;
      if (cur === value) continue;
      const own = was !== undefined && cur !== was;
      differs(`field:${name}`, cur ?? '', value, own, () => void (out = { ...out, blocks: setField(out.blocks, name, value, env.makeId) }), cur !== null && cur !== '' && was === undefined);
    }
    if (out !== page && row.included) work.set(page.id, out);
  };

  /** Eine Antwort zum Banner zählt zuletzt dazu: `home` bleibt, was die Zeile ohne sie wäre. */
  const settle = (row: ImportRow): void => {
    row.home = row.status;
    const b = row.banner;
    if (!b?.on || b.offer === null) return;
    row.changes.push({ key: 'banner', label: labelOf('banner'), before: '', after: '' });
    if (row.status === 'same' || row.status === 'link' || row.status === 'change') row.status = b.offer === 'replace' && b.from === null ? 'overwrite' : row.status === 'same' ? 'change' : row.status;
  };

  const planRow = (m: Match): RowWork => {
    const e = m.entry;
    const t = times.get(e.id);
    const time = typeof t === 'object' ? t : null;
    const row: ImportRow = {
      entry: e, status: m.newId ? 'new' : 'same', selected: selected(e), included: included(m),
      when: time ? formatItemWhen(cal, time) : '', page: m.page ? { id: m.page.id, title: displayTitle(m.page) } : m.joins?.newId ? { id: m.joins.newId, title: m.joins.entry.title } : null,
      options: m.options, offers: m.offers, problem: m.open?.text ?? null, changes: [], conflicts: [], hints: [...m.hints], own: false,
      home: m.open?.status ?? 'same', banner: null,
    };
    if (m.open) return { row: { ...row, status: m.open.status }, card: null, silent: false };
    if (!time) return { row: { ...row, status: 'error' }, card: null, silent: false };
    const card = m.card;
    const base = card?.imported;
    const pageId = m.newId ?? m.joins?.newId ?? m.page?.id ?? card?.pageId ?? null;
    const next: ImportedValues = {
      ...(base ?? {}),
      title: card && e.title === UNTITLED ? (base?.title ?? card.title) : e.title, era: e.kind === 'zeitalter', start: e.start, end: e.end,
      place: e.place || (base?.place ?? ''), order: e.order ?? base?.order ?? null,
      // Von Hand gelöst: Die frühere Seite bleibt gemerkt, daran erkennt auch der nächste Import das Lösen.
      pageId: pageId ?? base?.pageId ?? null, page: e.page ?? base?.page ?? null,
      ...(e.text !== null && e.action !== 'verknuepfen' ? { text: textHash(e.text) } : {}),
      ...(e.fields.length > 0 && e.action !== 'verknuepfen' ? { fields: { ...base?.fields, ...Object.fromEntries(e.fields) } } : {}),
    };
    if (m.newId) {
      next.made = true;
      next.named = titles.get(m.newId) ?? e.title;
      if (e.text !== null && e.action !== 'verknuepfen') {
        const doc = textToDoc(e.text, e.title, find);
        docs.set(e.id, doc);
        next.doc = docHash(doc);
      }
    }
    pageChanges(m, row, next);
    const b = banners.works.get(e.id);
    row.banner = b?.row ?? null;
    /** Das Bild, das die Karte bekommt; null = sie bleibt, wie sie ist. */
    let image: TimelineImage | null = null;
    if (b?.image) {
      if (b.row.on || b.same) {
        next.banner = b.image;
        delete next.offered;
      } else {
        next.offered = true;
        if (base?.pageId !== b.pageId && b.pageId !== null) delete next.banner;
      }
      if (b.pageId === null) image = b.row.on ? { source: 'file', name: b.image.file, fit: 'cover' } : null;
      else {
        if ((card?.image ?? null) === null && !base?.pictured) image = { source: 'page' };
        next.pictured = true;
      }
      if (b.row.on && b.row.offer === null && m.newId === null) row.changes.push({ key: 'banner', label: labelOf('banner'), before: '', after: '' });
    }
    if (!card) {
      const made = newItem(env.makeId(), time.start, {
        title: e.title, end: time.end, precision: time.precision, era: next.era, pageId, importId: e.id, imported: next, image,
        ...(e.place ? { place: e.place } : {}), ...(e.order !== null ? { order: e.order } : {}),
      });
      if (row.status === 'same') row.status = row.conflicts.length ? 'conflict' : 'link';
      settle(row);
      return { row, card: made, silent: false };
    }

    // Karte: Feld für Feld abgleichen.
    const patch: Partial<TimelineItem> = {};
    const merge = (key: string, o: { inFile: boolean; asFile: boolean; asBase: boolean; before: string; after: string; apply: () => void }) => {
      if ((base && o.inFile) || o.asFile) return;
      if (base && !o.asBase) {
        const side = decisions.sides?.[e.id]?.[key] ?? 'mine';
        row.conflicts.push({ key, label: labelOf(key), mine: o.before, file: o.after, side });
        if (side === 'file') o.apply();
        return;
      }
      row.changes.push({ key, label: labelOf(key), before: o.before, after: o.after });
      o.apply();
    };
    // Ohne eigenen Titel zeigt die Karte den ihrer Seite.
    const title = card.title.trim() || displayTitle(original.get(card.pageId ?? '') ?? card);
    if (e.title !== UNTITLED) merge('title', { inFile: base?.title === e.title, asFile: title === e.title, asBase: title === base?.title, before: title, after: e.title, apply: () => void (patch.title = e.title) });
    merge('era', { inFile: base?.era === next.era, asFile: card.era === next.era, asBase: card.era === base?.era, before: card.era ? 'ja' : 'nein', after: next.era ? 'ja' : 'nein', apply: () => void (patch.era = next.era) });
    const shown = (d: { start: ImportDate; end: ImportDate | null }) => shownDates(d.start, d.end);
    const same = (a: { start: ImportDate; end: ImportDate | null }, b: { start: ImportDate; end: ImportDate | null }) => sameDate(a.start, b.start) && sameDate(a.end, b.end);
    const cur = itemDates(cal, card);
    const exact = base !== undefined && same(base, e);
    // Das Datum der Datei bringt ihre Reihenfolge wieder mit (wer von Hand umdatiert, hatte sie abgelegt).
    const setTimes = () => Object.assign(patch, { start: time.start, end: time.end, precision: time.precision }, e.order !== null && card.order === undefined ? { order: e.order } : {});
    merge('when', { inFile: exact, asFile: same(cur, shown(e)), asBase: base !== undefined && same(cur, shown(base)), before: formatItemWhen(cal, card), after: row.when, apply: setTimes });
    // Genauer angegeben als gezeigt („März 1201 bis 1204“): die Lage zieht still nach.
    if (base && !exact && same(cur, shown(e)) && same(cur, shown(base))) setTimes();
    if (e.place) merge('place', { inFile: base?.place === e.place, asFile: (card.place ?? '') === e.place, asBase: (card.place ?? '') === base?.place, before: card.place ?? '', after: e.place, apply: () => void (patch.place = e.place) });
    if (e.order !== null) {
      const o = e.order;
      merge('order', { inFile: base?.order === o, asFile: card.order === o, asBase: (card.order ?? null) === (base?.order ?? null), before: card.order === undefined ? '' : String(card.order), after: String(o), apply: () => void (patch.order = o) });
    }
    if (pageId !== card.pageId) {
      if (!m.newId) row.changes.push({ key: 'pageId', label: labelOf('pageId'), before: displayTitle(now(card.pageId ?? '') ?? { title: '' }), after: row.page?.title ?? '' });
      patch.pageId = pageId;
    }
    if (image) {
      if (!b?.row.on) row.changes.push({ key: 'image', label: labelOf('image'), before: '', after: 'das Banner der Seite' });
      patch.image = image;
    }

    if (row.conflicts.length) row.status = 'conflict';
    // Eine Karte von Hand wird übernommen und verliert dabei etwas: Das ist Überschreiben, nicht bloß Verknüpfen.
    else if (!m.byId && row.changes.some((c) => c.before !== '' && (c.key === 'title' || c.key === 'when' || c.key === 'place'))) row.status = 'overwrite';
    else if (row.status === 'same' && !m.byId) row.status = 'link';
    else if (row.status === 'same' && row.changes.length) row.status = 'change';
    settle(row);
    // Ohne sichtbare Änderung bleibt eine Karte ohne Merkwerte (aus „Für Claude kopieren“), wie sie ist.
    const idle = row.status === 'same';
    if (idle) {
      const content = base?.doc === undefined ? undefined : now(card.pageId ?? '')?.content;
      row.own =
        (e.title !== UNTITLED && title !== e.title) || !same(cur, shown(e)) || (e.place !== '' && (card.place ?? '') !== e.place) || (card.pageId === null && pageId === null && (base?.pageId ?? null) !== null) ||
        (base?.named !== undefined && m.page !== null && m.page.title !== base.named) || (content !== undefined && docHash(content) !== base?.doc) ||
        (base?.banner !== undefined && m.page !== null && m.page.banner?.file !== base.banner.file && !given.has(`${m.page.id}|${m.page.banner?.file}`));
    }
    if (idle && !base) return { row, card: null, silent: false };
    const order = patch.start !== undefined && patch.order === undefined ? { order: card.order } : {};
    const { order: keptOrder, ...rest } = { ...card, ...order, ...patch };
    const result = cleanItem({ ...rest, ...(keptOrder !== undefined ? { order: keptOrder } : {}), importId: card.importId ?? e.id, imported: next });
    if (!m.byId) result.importId = e.id;
    // Nur der genannte Seitentitel weicht ab: kein Grund zu schreiben.
    const { page: _a, ...wasBase } = base ?? { page: null };
    const { page: _b, ...newBase } = next;
    if (idle && canonical(wasBase) === canonical(newBase) && result.start === card.start && result.end === card.end) return { row, card: null, silent: false };
    return { row, card: result, silent: idle };
  };
  for (const m of matches) {
    try {
      works.set(m.entry.id, planRow(m));
    } catch (error) {
      broken.set(m.entry.id, unreadable(error));
      m.open = { status: 'error', text: unreadable(error) };
      works.set(m.entry.id, planRow(m));
    }
  }

  // ── Neue Seiten: Oberseite zuerst, in der Reihenfolge der Zeit ──
  const created: string[] = [];
  const active = matches.filter((m) => works.get(m.entry.id)?.row.included === true);
  const doing = active.filter((m) => works.get(m.entry.id)?.row.status !== 'same');
  const nextOrder = new Map<string, number>();
  const placeUnder = (parentId: string | null): Pick<Page, 'parentId' | 'order' | 'isTemplate' | 'story' | 'area'> => {
    const parent = parentId === null ? undefined : now(parentId);
    const section = parent ? sectionOf(parent) : 'world';
    const key = parentId ?? '';
    const order = nextOrder.get(key) ?? orderAfterLast(tree.children(parentId, section));
    nextOrder.set(key, order + 1);
    return { parentId, order, ...flagsFor(section) };
  };
  const make = (id: string, parentId: string | null, title: string): Page => {
    const page = newPage({ id, now: env.now, title, ...placeUnder(parentId) });
    created.push(id);
    work.set(id, page);
    return page;
  };
  if (ready && doing.length > 0 && target.newPage) make(targetId, null, target.pageTitle);

  const byEntry = new Map(matches.map((m) => [m.entry.id, m]));
  const cardById = new Map((target.timeline?.items ?? []).flatMap((i): [string, TimelineItem][] => [[i.id, i], ...(i.importId !== undefined ? [[i.importId, i] as [string, TimelineItem]] : [])]));
  const done = new Set<string>();
  const addPage = (m: Match): void => {
    const e = m.entry;
    if (!m.newId || done.has(e.id)) return;
    done.add(e.id);
    const row = works.get(e.id)?.row;
    let parentId = targetId;
    if (e.parent !== null) {
      const up = byEntry.get(e.parent);
      if (up?.newId && included(up)) {
        addPage(up);
        parentId = up.newId;
      } else {
        const page = up?.page ?? (up?.newId ? undefined : now(cardById.get(e.parent)?.pageId ?? ''));
        if (alive(page)) parentId = page.id;
        else row?.hints.push(`Liegt unter „${target.pageTitle}“: Die übergeordnete Seite kommt nicht mit.`);
      }
    }
    const title = titles.get(m.newId) ?? e.title;
    let page = make(m.newId, parentId, title);
    if (e.action === 'verknuepfen') return;
    const doc = docs.get(e.id);
    if (doc) page = { ...page, content: doc };
    for (const [name, value] of e.fields) page = { ...page, blocks: setField(page.blocks, name, value, env.makeId) };
    work.set(page.id, page);
  };
  const inTime = [...active].sort((a, b) => a.entry.start.year - b.entry.start.year || (a.entry.order ?? Infinity) - (b.entry.order ?? Infinity) || a.entry.n - b.entry.n || 0);
  for (const m of inTime) addPage(m);

  // ── Karten ──
  const cards: string[] = [];
  if (doing.length > 0) {
    const changed = new Map<string, TimelineItem>();
    const added: TimelineItem[] = [];
    for (const m of inTime) {
      const w = works.get(m.entry.id);
      if (!w?.card) continue;
      if (m.card) changed.set(m.card.id, w.card);
      else added.push(w.card);
      if (!w.silent) cards.push(w.card.id);
    }
    if (changed.size + added.length > 0) {
      let page = now(targetId) as Page;
      if (target.newTab) page = addTimelineTab(page, tabId, target.tabName, env.makeId());
      work.set(targetId, updateTimeline(page, tabId, (t) => ({ ...t, items: [...t.items.map((i) => changed.get(i.id) ?? i), ...added] })));
    }
  }

  // ── Banner zuletzt: Jetzt gibt es auch die neuen Seiten. ──
  for (const [id, name] of banners.pages) {
    const page = now(id);
    if (page) work.set(id, { ...page, banner: { file: name, offsetY: 50 } });
  }

  const pages = [...work.values()].map((p) => (original.has(p.id) ? { ...p, updatedAt: env.now } : p));
  const rows = matches.map((m) => (works.get(m.entry.id) as RowWork).row);
  const counts: Record<RowStatus, number> = { new: 0, link: 0, overwrite: 0, change: 0, conflict: 0, same: 0, question: 0, error: 0 };
  // Was sich mit einer Antwort lösen lässt, ist eine Frage – „nicht möglich“ heißt: kein Ausweg.
  for (const r of rows) if (r.selected) counts[r.status === 'error' && r.offers.length > 0 ? 'question' : r.status]++;
  return {
    target: { pageId: target.pageId ?? (ready ? targetId : null), tabId: ready ? tabId : null, pageTitle: target.pageTitle, tabName: target.tabName, newPage: target.newPage, newTab: target.newTab, options: target.options },
    rows,
    notes: [...file.notes, ...(target.moved ? [`An ihren Karten erkannt: Die Zeitleiste heißt bei dir „${target.pageTitle} › ${target.tabName}“.`] : []), ...calendarNotes(file, world.calendar, cal)],
    missing: [...missing],
    pages,
    before: pages.flatMap((p) => original.get(p.id) ?? []),
    created,
    cards,
    counts,
    work: doing.length,
    banners: banners.count,
    images: banners.images,
    unknownImages: banners.unknown,
    warnings: rows.flatMap((r) => (r.included && r.banner?.problem ? [{ n: r.entry.n, title: r.entry.title, text: r.banner.problem }] : [])),
    bannerNote: bannerNote(file),
  };
}

const number = (n: number): string => n.toLocaleString('de-DE');

function bannerNote(file: TimelineFile): string | null {
  const n = file.images ? 0 : file.entries.filter((e) => e.banner !== null).length;
  if (n === 0) return null;
  return n === 1 ? 'Die Datei nennt 1 Banner. Das Bild kommt mit, wenn du das ZIP importierst.' : `Die Datei nennt ${number(n)} Banner. Die Bilder kommen mit, wenn du das ZIP importierst.`;
}

/** „58 neu · 6 verknüpft · 2 überschrieben · 1 Frage“; ohne etwas zu tun „Alles ist schon da.“ Zu fehlenden Bildern: `warningText`. */
export function importSummary(plan: Pick<TimelineImportPlan, 'counts'> & Partial<Pick<TimelineImportPlan, 'banners'>> & { target?: Pick<ImportTarget, 'options'> }): string {
  const c = plan.counts;
  const questions = c.question + (plan.target?.options.length ? 1 : 0);
  const parts = [
    c.new ? `${number(c.new)} neu` : '',
    c.link ? `${number(c.link)} verknüpft` : '',
    c.overwrite ? `${number(c.overwrite)} überschrieben` : '',
    c.change ? `${number(c.change)} geändert` : '',
    c.conflict ? `${number(c.conflict)} zu wählen` : '',
    questions ? (questions === 1 ? '1 Frage' : `${number(questions)} Fragen`) : '',
    c.error ? `${number(c.error)} nicht möglich` : '',
    plan.banners ? `${number(plan.banners)} Banner` : '',
  ].filter((t) => t !== '');
  return parts.length ? parts.join(' · ') : 'Alles ist schon da.';
}

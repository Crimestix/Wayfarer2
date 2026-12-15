import { freshInlineBlocks } from './encounter';
import { DEFAULT_ICON, EMPTY_DOC, type DocNode, type Page, type PageTab, type ShelfArea, type SidebarBlock, type StoryKind } from './types';

export type IdMaker = () => string;

export const makeId: IdMaker = () => crypto.randomUUID();

export function newPage(input: {
  id: string;
  parentId: string | null;
  order: number;
  now: number;
  title?: string;
  isTemplate?: boolean;
  story?: boolean;
  /** Eigener Bereich (Gruppe, Bestiarium …); gilt nicht für Vorlagen und Geschichte. */
  area?: ShelfArea | null;
  icon?: string;
  storyKind?: StoryKind | null;
}): Page {
  return {
    id: input.id,
    parentId: input.parentId,
    order: input.order,
    title: input.title ?? '',
    icon: input.icon ?? DEFAULT_ICON,
    isTemplate: input.isTemplate ?? false,
    story: input.isTemplate === true ? false : input.story ?? false,
    area: input.isTemplate === true || input.story === true ? null : input.area ?? null,
    playState: null,
    branching: false,
    storyKind: input.isTemplate === true ? null : input.storyKind ?? null,
    summary: '',
    hidden: false,
    deletedAt: null,
    deletedRoot: false,
    content: EMPTY_DOC,
    tabs: [],
    kindIds: [],
    aliases: [],
    placements: [],
    banner: null,
    blocks: [],
    presence: null,
    stage: null,
    window: null,
    createdAt: input.now,
    updatedAt: input.now,
  };
}

export function displayTitle(page: Pick<Page, 'title'>): string {
  const t = page.title.trim();
  return t === '' ? 'Ohne Titel' : t;
}

/** Tiefe Kopie über JSON – Seiteninhalte sind reines JSON. */
export function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function cloneBlocks(blocks: SidebarBlock[], makeId: IdMaker): SidebarBlock[] {
  return blocks.map((b) => {
    if (b.kind === 'fields') {
      return { ...b, id: makeId(), sourceId: b.id, rows: b.rows.map((r) => ({ ...r, id: makeId() })) };
    }
    return { ...b, id: makeId(), sourceId: b.id };
  });
}

/** Neue Seite aus einer Vorlage: Inhalt, Symbol, Banner und Seitenleiste werden übernommen. */
export function pageFromTemplate(
  template: Page,
  input: { id: string; parentId: string | null; order: number; now: number; title?: string; isTemplate?: boolean; story?: boolean },
  makeIdFn: IdMaker,
): Page {
  return {
    ...newPage({ ...input, icon: template.icon }),
    // Begegnungen kommen ohne Spielstand mit (alle Wesen voll), ein Feldsatz als Werte-Block, der ihm folgt; alles
    // andere wie in der Vorlage.
    content: freshInlineBlocks(cloneJson<DocNode>(template.content), template.id),
    tabs: cloneTabs(template.tabs, makeIdFn).map((t) => ({ ...t, content: freshInlineBlocks(t.content, template.id) })),
    kindIds: input.isTemplate ? [] : [template.id],
    banner: template.banner ? { ...template.banner } : null,
    blocks: cloneBlocks(template.blocks, makeIdFn),
    // Eine Kurzfassung der Vorlage kommt mit – wie ihr Text.
    summary: template.summary,
    // Eine Vorlage für Personen bringt die Art des Aufenthalts mit – den Tagesablauf (bestimmte Pins) nicht.
    presence: templatePresence(template),
  };
}

/** Aufenthalt, den eine Seite aus einer Vorlage erbt: nur die Art, ohne Zeilen. */
export function templatePresence(template: Pick<Page, 'presence'>): Page['presence'] {
  const p = template.presence;
  if (p === null) return null;
  return p.mode === 'stationary' ? { mode: 'stationary' } : { mode: 'moving', routine: [] };
}

export function cloneTabs(tabs: PageTab[], makeIdFn: IdMaker): PageTab[] {
  return tabs.map((t) => ({ id: makeIdFn(), name: t.name, content: cloneJson<DocNode>(t.content), ...(t.map ? { map: cloneJson(t.map) } : {}), ...(t.timeline ? { timeline: cloneJson(t.timeline) } : {}) }));
}

// ---------------------------------------------------------------- Reiter

export const MAIN_TAB_NAME = 'Übersicht';

/** Alle Texte einer Seite: Hauptseite und weitere Reiter. */
export function pageDocs(page: Pick<Page, 'content' | 'tabs'>): DocNode[] {
  return [page.content, ...page.tabs.map((t) => t.content)];
}

/** Text eines Reiters; `null` oder unbekannt = Hauptseite. */
export function tabDoc(page: Page, tabId: string | null): DocNode {
  return page.tabs.find((t) => t.id === tabId)?.content ?? page.content;
}

/** Gibt es den Reiter (noch)? Sonst gilt die Hauptseite. */
export function validTab(page: Page, tabId: string | null): string | null {
  return tabId !== null && page.tabs.some((t) => t.id === tabId) ? tabId : null;
}

/** Schreibt den Text eines Reiters. Gibt es den Reiter nicht mehr, bleibt die Seite unverändert. */
export function setTabDoc(page: Page, tabId: string | null, content: DocNode): Page {
  if (tabId === null) return { ...page, content };
  if (!page.tabs.some((t) => t.id === tabId)) return page;
  return { ...page, tabs: page.tabs.map((t) => (t.id === tabId ? { ...t, content } : t)) };
}

export function addTab(page: Page, id: string, name: string): Page {
  return { ...page, tabs: [...page.tabs, { id, name, content: EMPTY_DOC }] };
}

export function renameTab(page: Page, tabId: string, name: string): Page {
  return { ...page, tabs: page.tabs.map((t) => (t.id === tabId ? { ...t, name } : t)) };
}

export function removeTab(page: Page, tabId: string): Page {
  return { ...page, tabs: page.tabs.filter((t) => t.id !== tabId) };
}

/** Verschiebt einen Reiter um `by` Plätze (die Hauptseite bleibt immer vorn). */
export function moveTab(page: Page, tabId: string, by: number): Page {
  const from = page.tabs.findIndex((t) => t.id === tabId);
  if (from < 0) return page;
  const to = Math.min(page.tabs.length - 1, Math.max(0, from + by));
  if (to === from) return page;
  const tabs = [...page.tabs];
  const [tab] = tabs.splice(from, 1);
  if (tab) tabs.splice(to, 0, tab);
  return { ...page, tabs };
}

/** Name für einen neuen Reiter: „Neuer Reiter“, „Neuer Reiter 2“ … */
export function nextTabName(page: Pick<Page, 'tabs'>, base = 'Neuer Reiter'): string {
  const names = new Set(page.tabs.map((t) => t.name));
  if (!names.has(base)) return base;
  for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`;
}

/** Ist der Reiter leer (nur leere Absätze)? Dann darf er ohne Rückfrage weg. */
export function isEmptyDoc(doc: DocNode): boolean {
  return (doc.content ?? []).every((n) => n.type === 'paragraph' && !(n.content ?? []).length);
}

/**
 * Ist die Seite komplett leer? Kein Text (auch in keinem Reiter), kein Banner, nichts in der
 * Seitenleiste, keine Art. Titel, Symbol, Zweitnamen und Karten zählen nicht – eine Seite mit
 * Karte, aber ohne Text ist leer. Nur dann wird „Vorlage wählen“ angeboten.
 */
export function isBlankPage(page: Page): boolean {
  return !page.isTemplate && page.banner === null && page.blocks.length === 0 && page.kindIds.length === 0 && isEmptyDoc(page.content) && page.tabs.every((t) => isEmptyDoc(t.content));
}

/**
 * Füllt eine leere Seite aus einer Vorlage, als wäre sie daraus entstanden. Titel, Stelle im Baum,
 * Zweitnamen, eigene Reiter und ein selbst gewähltes Symbol bleiben. Eine nicht leere Seite bleibt unverändert.
 */
export function fillFromTemplate(page: Page, template: Page, makeIdFn: IdMaker, now: number): Page {
  if (!isBlankPage(page)) return page;
  return {
    ...page,
    icon: page.icon === DEFAULT_ICON ? template.icon : page.icon,
    content: cloneJson<DocNode>(template.content),
    // Eigene Reiter (etwa die Karte) bleiben, die der Vorlage kommen dahinter.
    tabs: [...page.tabs, ...cloneTabs(template.tabs, makeIdFn)],
    kindIds: [template.id],
    banner: template.banner ? { ...template.banner } : null,
    blocks: cloneBlocks(template.blocks, makeIdFn),
    presence: page.presence ?? templatePresence(template),
    updatedAt: now,
  };
}

// ---------------------------------------------------------------- Seitenart

/** Die Arten (Vorlagen) einer Seite in gespeicherter Reihenfolge, soweit es die Vorlagen gibt. */
export function kindsOf(page: Page, get: (id: string) => Page | undefined): Page[] {
  if (page.isTemplate) return [];
  const out: Page[] = [];
  for (const id of page.kindIds) {
    const kind = get(id);
    if (kind && kind.isTemplate && kind.deletedAt === null && !out.includes(kind)) out.push(kind);
  }
  return out;
}

/** Die erste Art einer Seite (für Stellen, die nur eine zeigen). */
export function kindOf(page: Page, get: (id: string) => Page | undefined): Page | undefined {
  return kindsOf(page, get)[0];
}

// ---------------------------------------------------------------- Zweitnamen

const aliasKey = (s: string) => s.trim().toLocaleLowerCase('de').replace(/\s+/g, ' ');

/** Zweitnamen aufräumen: ohne Leeres, ohne Doppelte (Groß/Klein egal), ohne den Titel selbst. */
export function cleanAliases(names: readonly string[], title = ''): string[] {
  const seen = new Set<string>([aliasKey(title)]);
  seen.add('');
  const out: string[] = [];
  for (const raw of names) {
    const name = raw.trim().replace(/\s+/g, ' ');
    const key = aliasKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/** Setzt die Zweitnamen einer Seite; ändert sich nichts, bleibt die Seite dieselbe. */
export function setAliases(page: Page, names: readonly string[]): Page {
  const next = cleanAliases(names, page.title);
  return next.length === page.aliases.length && next.every((n, i) => n === page.aliases[i]) ? page : { ...page, aliases: next };
}

export function addAlias(page: Page, name: string): Page {
  return setAliases(page, [...page.aliases, name]);
}

export function removeAlias(page: Page, name: string): Page {
  const key = aliasKey(name);
  return setAliases(page, page.aliases.filter((a) => aliasKey(a) !== key));
}

/** Zweitnamen als eine Zeile zum Bearbeiten („der Erbauer, Alter Wolf“). */
export function aliasesText(page: Pick<Page, 'aliases'>): string {
  return page.aliases.join(', ');
}

/** Liest eine Zeile mit Zweitnamen; getrennt durch Komma, Strichpunkt oder Zeilenumbruch. */
export function parseAliases(text: string, title = ''): string[] {
  return cleanAliases(text.split(/[,;\n]/), title);
}

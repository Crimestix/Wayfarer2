import { DEFAULT_ICON, EMPTY_DOC, type DocNode, type Page, type SidebarBlock } from './types';

export type IdMaker = () => string;

export const makeId: IdMaker = () => crypto.randomUUID();

export function newPage(input: {
  id: string;
  parentId: string | null;
  order: number;
  now: number;
  title?: string;
  isTemplate?: boolean;
  icon?: string;
}): Page {
  return {
    id: input.id,
    parentId: input.parentId,
    order: input.order,
    title: input.title ?? '',
    icon: input.icon ?? DEFAULT_ICON,
    isTemplate: input.isTemplate ?? false,
    hidden: false,
    deletedAt: null,
    deletedRoot: false,
    content: EMPTY_DOC,
    banner: null,
    blocks: [],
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
      return { ...b, id: makeId(), rows: b.rows.map((r) => ({ ...r, id: makeId() })) };
    }
    return { ...b, id: makeId() };
  });
}

/** Neue Seite aus einer Vorlage: Inhalt, Symbol, Banner und Seitenleiste werden übernommen. */
export function pageFromTemplate(
  template: Page,
  input: { id: string; parentId: string | null; order: number; now: number; title?: string; isTemplate?: boolean },
  makeIdFn: IdMaker,
): Page {
  return {
    ...newPage({ ...input, icon: template.icon }),
    content: cloneJson<DocNode>(template.content),
    banner: template.banner ? { ...template.banner } : null,
    blocks: cloneBlocks(template.blocks, makeIdFn),
  };
}

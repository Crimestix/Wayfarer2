import { pageDocs } from './pages';
import type { DocNode, Page } from './types';

export const PAGE_LINK = 'pageLink';

/** Alle Seiten-IDs, auf die ein Text verweist. */
export function linkedIds(doc: DocNode): Set<string> {
  const out = new Set<string>();
  const walk = (n: DocNode) => {
    if(n.type==='wwBlock'){
      const d=n.attrs?.data as {source?:{page?:string};inn?:{rule?:{source?:{page?:string}}}}|undefined;
      const id=d?.source?.page??d?.inn?.rule?.source?.page;
      if(id)out.add(id);
    }
    if (n.type === PAGE_LINK) {
      const id = n.attrs?.['id'];
      if (typeof id === 'string' && id !== '') out.add(id);
    }
    n.content?.forEach(walk);
  };
  walk(doc);
  return out;
}

/** Seiten (nicht im Papierkorb), die auf `id` verweisen – „Wird erwähnt in“. */
export function mentionedIn(pages: Iterable<Page>, id: string): Page[] {
  const out: Page[] = [];
  for (const p of pages) {
    if (p.id === id || p.deletedAt !== null) continue;
    if (pageDocs(p).some((d) => linkedIds(d).has(id))) out.push(p);
  }
  return out.sort((a, b) => a.title.localeCompare(b.title, 'de'));
}

const BLOCK_TYPES = new Set(['paragraph', 'heading', 'listItem', 'taskItem', 'tableCell', 'tableHeader', 'codeBlock', 'detailsSummary']);

/** Reiner Text eines Dokuments; Absätze durch Zeilenumbrüche getrennt. Geheimnisse optional ausgelassen. */
export function plainText(doc: DocNode, opts: { skipSecrets?: boolean } = {}): string {
  const parts: string[] = [];
  const walk = (n: DocNode) => {
    if (opts.skipSecrets && n.type === 'secret') return;
    if (n.type === 'text' && typeof n.text === 'string') parts.push(n.text);
    else if (n.type === PAGE_LINK) parts.push(String(n.attrs?.['label'] ?? ''));
    else if(n.type==='wwBlock'){
      const b=n.attrs?.data as {inn?:{original:DocNode};rows?:{name:string;value:string}[];label?:string}|undefined;
      if(b?.inn?.original)walk(b.inn.original);
      if(b?.rows)b.rows.forEach(r=>parts.push(r.name+' '+r.value+'\n'));
      if(b?.label)parts.push(b.label+'\n');
    }
    else if (n.type === 'hardBreak') parts.push('\n');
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

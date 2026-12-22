import { pageDocs } from './pages';
import { groupItemRefs, plainText } from './links';
import type { Page } from './types';

/** Kleinbuchstaben, ohne Akzente; ß bleibt erkennbar als „ss“. */
export function normalize(s: string): string {
  return s
    .toLocaleLowerCase('de')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

export interface SearchHit {
  page: Page;
  score: number;
  /** Textstelle, wenn der Treffer im Inhalt liegt. */
  snippet: string | null;
  /** Der Zweitname, über den die Seite gefunden wurde – null, wenn schon der Titel passt. */
  alias: string | null;
}

function titleScore(title: string, q: string): number {
  if (title === q) return 100;
  if (title.startsWith(q)) return 80;
  if (title.split(/[\s\-–(),.]+/).some((w) => w.startsWith(q))) return 60;
  if (title.includes(q)) return 40;
  return 0;
}

function snippetAround(text: string, normText: string, q: string): string {
  const at = normText.indexOf(q);
  // Normalisieren kann Längen verschieben (ß → ss); der Ausschnitt ist nur ungefähr – das genügt.
  const start = Math.max(0, at - 40);
  const end = Math.min(text.length, at + q.length + 60);
  return `${start > 0 ? '… ' : ''}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${end < text.length ? ' …' : ''}`;
}

/**
 * Text einer Seite zum Durchsuchen, einmal je Stand der Seite (Seiten sind unveränderliche Objekte) – so bleibt die
 * Suche auch mit einem übernommenen Regelwerk (über 1.500 Seiten) bei jedem Tastendruck schnell.
 */
const textCache = new WeakMap<Page, { content: Page['content']; tabs: Page['tabs']; summary: string; text: string; normText: string; refs: string[] }>();
function pageText(page: Page): { text: string; normText: string; refs: string[] } {
  const hit = textCache.get(page);
  if (hit && hit.content === page.content && hit.tabs === page.tabs && hit.summary === page.summary) return hit;
  // Die Kurzfassung (Geschichte) zählt wie Text.
  const text = [page.summary, ...pageDocs(page).map((d) => plainText(d, { stats: true }))].filter((t) => t !== '').join(' ');
  const entry = { content: page.content, tabs: page.tabs, summary: page.summary, text, normText: normalize(text), refs: pageDocs(page).flatMap(groupItemRefs) };
  textCache.set(page, entry);
  return entry;
}

/** Sucht in Titeln, Zweitnamen und Text. Alle Wörter der Suche müssen vorkommen. */
export function searchPages(pages: Iterable<Page>, query: string, limit = 30): SearchHit[] {
  const words = normalize(query).trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const full = words.join(' ');
  const hits: SearchHit[] = [];
  let titles: Map<string, string> | null = null;
  for (const page of pages) {
    if (page.deletedAt !== null) continue;
    const title = normalize(page.title);
    let score = titleScore(title, full);
    let snippet: string | null = null;
    let alias: string | null = null;
    const allInTitle = words.every((w) => title.includes(w));
    if (score === 0 && allInTitle) score = 30;
    // Zweitnamen zählen wie der Titel, knapp dahinter; der Titel gewinnt, wenn beide passen.
    for (const name of page.aliases) {
      const n = normalize(name);
      let s = titleScore(n, full);
      if (s === 0 && words.every((w) => n.includes(w))) s = 30;
      if (s - 2 > score) {
        score = s - 2;
        alias = name;
      }
    }
    if (score === 0) {
      const names = normalize(page.aliases.join(' '));
      let { text, normText } = pageText(page);
      const refs = pageText(page).refs;
      if (refs.length) {
        // Gegenstände der Gruppe, die nur auf eine Regelseite verweisen, heißen wie diese.
        titles ??= new Map([...pages].map((p) => [p.id, p.title]));
        const names = refs.flatMap((id) => titles?.get(id) ?? []);
        text = [text, ...names].join(' ');
        normText = normalize(text);
      }
      const haystack = `${title} ${names} ${normText}`;
      if (words.every((w) => haystack.includes(w))) {
        score = 10;
        const first = words.find((w) => normText.includes(w));
        if (first) snippet = snippetAround(text, normText, first);
      }
    }
    if (score > 0) {
      if (page.isTemplate) score -= 5;
      hits.push({ page, score, snippet, alias });
    }
  }
  hits.sort((a, b) => b.score - a.score || a.page.title.localeCompare(b.page.title, 'de'));
  return hits.slice(0, limit);
}

/** Zuletzt besucht: neueste vorn, ohne Doppelte. */
export function pushRecent(list: readonly string[], id: string, max = 12): string[] {
  return [id, ...list.filter((x) => x !== id)].slice(0, max);
}

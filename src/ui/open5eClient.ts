/**
 * Abruf von Open5e (nur https://api.open5e.com). Seiten zu 500 Datensätzen, dem `next`-Verweis folgen, bei 429/5xx
 * höchstens dreimal mit Pause wiederholen, abbrechbar. Nichts wird gespeichert – angelegt wird erst mit „Anlegen“.
 * Prüfen und Umformen der Datensätze: src/domain/open5e.ts.
 */
import { o5Document, o5Page, o5SafeUrl, o5Url, OPEN5E_ORIGIN, type O5Document, type O5Kind } from '../domain/open5e';

export type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

const defaultFetch: FetchLike = (url, init) => fetch(url, init);
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson(url: string, f: FetchLike, signal?: AbortSignal, waitMs = 800): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    const res = await f(url, signal ? { signal } : {});
    if (res.ok) return res.json();
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await pause(waitMs * (attempt + 1));
      continue;
    }
    throw new Error(`Open5e antwortet mit ${res.status}.`);
  }
}

/** Alle Datensätze einer Art in einem Dokument. */
export async function fetchAllRecords(
  kind: O5Kind,
  documentKey: string,
  opts: { fetch?: FetchLike; signal?: AbortSignal; onProgress?: (done: number, total: number) => void; waitMs?: number } = {},
): Promise<unknown[]> {
  const f = opts.fetch ?? defaultFetch;
  const out: unknown[] = [];
  let url: string | null = o5Url(kind, documentKey);
  const seen = new Set<string>();
  while (url && !seen.has(url)) {
    seen.add(url);
    const page = o5Page(await getJson(url, f, opts.signal, opts.waitMs));
    if (!page) throw new Error('Open5e liefert etwas Unerwartetes.');
    out.push(...page.results);
    opts.onProgress?.(out.length, page.count);
    url = o5SafeUrl(page.next);
  }
  return out;
}

/** Alle Dokumente (Bücher) mit Verlag, Regelstand und Lizenz – über alle Seiten (`next`), wie fetchAllRecords. */
export async function fetchDocuments(opts: { fetch?: FetchLike; signal?: AbortSignal } = {}): Promise<O5Document[]> {
  const f = opts.fetch ?? defaultFetch;
  const out: O5Document[] = [];
  let url: string | null = `${OPEN5E_ORIGIN}/v2/documents/?limit=200`;
  const seen = new Set<string>();
  while (url && !seen.has(url)) {
    seen.add(url);
    const page = o5Page(await getJson(url, f, opts.signal));
    if (!page) throw new Error('Open5e liefert etwas Unerwartetes.');
    out.push(...page.results.map(o5Document).filter((d): d is O5Document => d !== null));
    url = o5SafeUrl(page.next);
  }
  return out;
}

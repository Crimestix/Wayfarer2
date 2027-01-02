/**
 * Zwei Änderungen an derselben Seite zusammenführen: Ein großer Schreibvorgang (Zeitleisten-Import, Zurücknehmen) lief,
 * und währenddessen hat der Spielleiter dieselbe Seite geändert. Gemischt wird Feld für Feld, bei Reitern, Gruppen, Karten
 * und Bausteinen je Kennung. Haben beide dasselbe Feld geändert, gilt das eben von Hand Geänderte.
 */
import { canonical } from './srdImport';
import type { Page } from './types';

type Obj = Record<string, unknown>;
type Entry = Obj & { id: string };

const same = (a: unknown, b: unknown): boolean => a === b || (a !== undefined && b !== undefined && canonical(a) === canonical(b));
const isEntries = (v: unknown): v is Entry[] => Array.isArray(v) && v.every((x) => typeof x === 'object' && x !== null && typeof (x as Obj)['id'] === 'string');
const isPlain = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Diese Felder haben innen Einträge mit Kennung und werden weiter aufgeteilt; alles andere gilt als Ganzes. */
const DEEP = new Set(['tabs', 'timeline', 'items', 'lanes', 'blocks', 'rows']);

function mergeValue(key: string, was: unknown, next: unknown, cur: unknown): unknown {
  if (same(cur, was)) return next;
  if (same(next, was)) return cur;
  if (!DEEP.has(key)) return cur;
  if (isEntries(next) && isEntries(cur)) return mergeEntries(isEntries(was) ? was : [], next, cur);
  return isPlain(was) && isPlain(next) && isPlain(cur) ? mergeFields(was, next, cur) : cur;
}

function mergeFields<T extends Obj>(was: T, next: T, cur: T): T {
  const out: Obj = {};
  for (const k of new Set([...Object.keys(cur), ...Object.keys(next)])) {
    const v = mergeValue(k, was[k], next[k], cur[k]);
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

/** Die Ordnung von jetzt, danach das Neue. Von Hand Entferntes bleibt weg; was der Schreibvorgang entfernt, nur, wenn es unberührt ist. */
function mergeEntries(was: readonly Entry[], next: readonly Entry[], cur: readonly Entry[]): Entry[] {
  const old = new Map(was.map((x) => [x.id, x]));
  const made = new Map(next.map((x) => [x.id, x]));
  const here = new Set(cur.map((x) => x.id));
  const kept = cur.flatMap((c): Entry[] => {
    const w = old.get(c.id);
    const n = made.get(c.id);
    if (!w) return [c];
    if (!n) return same(c, w) ? [] : [c];
    return [c === w ? n : n === w ? c : mergeFields(w, n, c)];
  });
  const added = next.filter((n) => !here.has(n.id) && !old.has(n.id));
  return [...kept, ...added];
}

/** `was`: gemeinsamer Ausgangspunkt, `next`: die geschriebene Fassung, `cur`: was inzwischen im Speicher steht. */
export const mergePage = (was: Page, next: Page, cur: Page): Page => mergeFields(was as unknown as Obj, next as unknown as Obj, cur as unknown as Obj) as unknown as Page;

/**
 * Spielerfigur als flaches Verzeichnis „Pfad → Wert mit Stempel“ – gemeinsam für Weltwerk, den Dienst und die
 * Spieler-App. Je Pfad gilt der Eintrag mit dem späteren Stempel („zuletzt geändert gilt“); was dabei verdrängt wird,
 * meldet `mergeEntries` als `lost`, damit es in den Verlauf kommt (nie Daten verlieren).
 *
 * `mergeEntries` ist kommutativ, assoziativ und idempotent: Reihenfolge und Wiederholung ändern das Ergebnis nicht.
 * Darum dürfen ohne Netz gesammelte Änderungen jederzeit und beliebig oft einfließen.
 *
 * Diese Datei ist rein und kommt ohne andere Module aus (der Dienst prüft sie ohne Browser-Typen mit).
 */

export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

/** Zeitpunkt einer Änderung: Zeit (ms, an der Dienstzeit ausgerichtet), Zähler bei gleicher Zeit, Gerät oder 'sl'. */
export interface Stamp {
  at: number;
  n: number;
  by: string;
}

/** Ein Wert mit Stempel. `v === null` ist ein Grabstein (gelöscht) – er bleibt stehen, damit Löschen gewinnt. */
export interface Entry {
  v: Json;
  s: Stamp;
}

export type CharEntries = Record<string, Entry>;

/** Eine Figur: Kennung, Besitzer (Kennung des Spielers), Stand beim Dienst (`rev`) und ihre Einträge. */
export interface CharDoc {
  id: string;
  owner: string;
  rev: number;
  e: CharEntries;
}

/** Ein verdrängter Wert: was an `path` stand, mit seinem Stempel, und wann (Stempelzeit des Gewinners) er wich. */
export interface LostValue {
  path: string;
  v: Json;
  s: Stamp;
  replacedAt: number;
}

/** Stempel aus der Zukunft werden auf höchstens so weit nach der Dienstzeit gekürzt. */
export const FUTURE_LIMIT_MS = 5 * 60 * 1000;

// ---------------------------------------------------------------- Vergleichen und Verschmelzen

/** Ordnung der Stempel: Zeit, dann Zähler, dann Gerät. 0 nur bei völlig gleichem Stempel. */
export function compareStamp(a: Stamp, b: Stamp): number {
  if (a.at !== b.at) return a.at < b.at ? -1 : 1;
  if (a.n !== b.n) return a.n < b.n ? -1 : 1;
  if (a.by !== b.by) return a.by < b.by ? -1 : 1;
  return 0;
}

/** Feste Schreibweise eines Wertes (Schlüssel sortiert) – zum Vergleichen. */
export function canonicalJson(v: Json): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(v).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k] as Json)}`).join(',')}}`;
}

export const sameJson = (a: Json, b: Json): boolean => canonicalJson(a) === canonicalJson(b);

/**
 * Der gewinnende von zwei Einträgen desselben Pfades: der spätere Stempel. Bei völlig gleichem Stempel (darf nicht
 * vorkommen, ein Gerät vergibt jeden Stempel nur einmal) entscheidet die Schreibweise des Wertes – so bleibt das
 * Ergebnis unabhängig von der Reihenfolge.
 */
function winner(a: Entry, b: Entry): Entry {
  const c = compareStamp(a.s, b.s);
  if (c !== 0) return c > 0 ? a : b;
  return canonicalJson(a.v) >= canonicalJson(b.v) ? a : b;
}

/**
 * Zwei Stände verschmelzen. `merged` = je Pfad der spätere Eintrag. `changed` = Pfade, an denen `merged` von `a`
 * abweicht (das, was bei `a` neu ankam). `lost` = genau die verdrängten Werte: Einträge, die verloren haben und einen
 * anderen Wert trugen als der Gewinner. Verdrängte Grabsteine sind kein Verlust und fehlen darin.
 */
export function mergeEntries(a: CharEntries, b: CharEntries): { merged: CharEntries; lost: LostValue[]; changed: string[] } {
  const merged: CharEntries = { ...a };
  const lost: LostValue[] = [];
  const changed: string[] = [];
  for (const [path, eb] of Object.entries(b)) {
    const ea = Object.hasOwn(a, path) ? a[path] : undefined;
    if (!ea) {
      merged[path] = eb;
      changed.push(path);
      continue;
    }
    const w = winner(ea, eb);
    const loser = w === ea ? eb : ea;
    merged[path] = w;
    if (w !== ea && !(compareStamp(w.s, ea.s) === 0 && sameJson(w.v, ea.v))) changed.push(path);
    if (compareStamp(loser.s, w.s) !== 0 && loser.v !== null && !sameJson(loser.v, w.v)) {
      lost.push({ path, v: loser.v, s: loser.s, replacedAt: w.s.at });
    }
  }
  return { merged, lost, changed: changed.sort() };
}

/** Einträge, die noch nicht bestätigt sind: deren Stempel später ist als der bestätigte (oder ganz ohne Bestätigung). */
export function entriesSince(e: CharEntries, acked: Record<string, Stamp>): CharEntries {
  const out: CharEntries = {};
  for (const [path, entry] of Object.entries(e)) {
    const a = Object.hasOwn(acked, path) ? acked[path] : undefined;
    if (!a || compareStamp(entry.s, a) > 0) out[path] = entry;
  }
  return out;
}

/** Die Stempel aller Einträge (für eine Bestätigung). */
export function stampsOf(e: CharEntries): Record<string, Stamp> {
  const out: Record<string, Stamp> = {};
  for (const [path, entry] of Object.entries(e)) out[path] = entry.s;
  return out;
}

// ---------------------------------------------------------------- Uhr

/** Uhr eines Geräts: liefert streng steigende Stempel. `observe` hebt sie über einen gesehenen Stempel. */
export interface StampClock {
  (): Stamp;
  observe(s: Stamp): void;
}

/**
 * Uhr für die Stempel eines Geräts (`device`, beim Spielleiter 'sl'). `offsetMs` = Dienstzeit minus Gerätezeit (aus
 * `serverTime` in hello). Stempel steigen streng, auch wenn die Gerätezeit zurückspringt: dann bleibt die Zeit stehen
 * und der Zähler zählt hoch. Nach `observe` ist jeder neue Stempel später als der gesehene – eine Änderung nach dem
 * Ansehen gewinnt also immer.
 */
export function stampClock(device: string, offsetMs: number, now: () => number = Date.now): StampClock {
  let last: Stamp | null = null;
  const next = (): Stamp => {
    const t = Math.round(now() + (Number.isFinite(offsetMs) ? offsetMs : 0));
    let s: Stamp;
    if (!last || t > last.at) s = { at: t, n: 0, by: device };
    else s = { at: last.at, n: last.n + 1, by: device };
    last = s;
    return s;
  };
  const clock = next as StampClock;
  clock.observe = (s: Stamp) => {
    if (!last || compareStamp(s, last) > 0) last = { at: s.at, n: s.n, by: device };
  };
  return clock;
}

/** Stempel aus der Zukunft auf höchstens `FUTURE_LIMIT_MS` nach der Dienstzeit kürzen; Unsinn wird zur Dienstzeit. */
export function clampStamp(s: Stamp, serverNow: number): Stamp {
  const limit = serverNow + FUTURE_LIMIT_MS;
  if (!Number.isFinite(s.at)) return { ...s, at: serverNow };
  return s.at > limit ? { ...s, at: limit } : s;
}

/** Alle Stempel eines Standes kürzen (siehe `clampStamp`). Unveränderte Einträge bleiben dieselben Objekte. */
export function clampEntries(e: CharEntries, serverNow: number): CharEntries {
  const out: CharEntries = {};
  for (const [path, entry] of Object.entries(e)) {
    const s = clampStamp(entry.s, serverNow);
    out[path] = s === entry.s ? entry : { v: entry.v, s };
  }
  return out;
}

// ---------------------------------------------------------------- Pfade

/** Gestalt eines Pfades: Kleinbuchstaben vorn, dann Abschnitte aus Buchstaben, Ziffern, „_“ und „-“. */
const PATH = /^[a-z]{1,12}(\/[A-Za-z0-9_-]{1,80}){0,3}$/;
export const PATH_MAX = 200;

/**
 * Ist das ein gültiger Pfad? Der Dienst prüft nur die Gestalt, nicht die Bedeutung (die kennt nur der Bogen).
 * „constructor“ passt zur Gestalt, steht aber an jedem Objekt schon da – das ist kein Eintrag.
 */
export const isCharPath = (path: string): boolean => path.length <= PATH_MAX && PATH.test(path) && !(path in Object.prototype);

/** Teile eines Gegenstands: Seite, Name, Menge, angelegt, eingestimmt, Notiz, Behälter (`in`), Gewicht je Stück in kg
 * (`wt`), Kosten als Text (`cost`). */
export type ItemKey = 'ref' | 'name' | 'qty' | 'eq' | 'att' | 'note' | 'in' | 'wt' | 'cost' | 'box' | 'base';

/** Die Pfade der ersten Phase. Werte hängen an der Kennung des Feldes der Feldliste „Spielerfigur“. */
export const P = {
  name: 'name',
  image: 'img',
  notes: 'notes',
  /** Eigener Wert eines Feldes der Feldliste (Zahl, Text oder Vorrat {cur, max}). */
  value: (fieldId: string): string => `v/${fieldId}`,
  /** Ein Teil eines Gegenstands im Inventar: Name, Menge, angelegt (eq) … */
  item: (id: string, k: ItemKey): string => `inv/${id}/${k}`,
  /** Wahl am Exemplar eines Gegenstands (Baustein 'item': +1/+2/+3, Schadensart …) – Liste der Kennungen. */
  itemPick: (id: string, choiceId: string): string => `inv/${id}/o-${choiceId}`,
  /** Laufendes (temporäre TP, Münzen …). */
  state: (k: string): string => `st/${k}`,
} as const;

export type CharPath =
  | { kind: 'name' | 'image' | 'notes' }
  | { kind: 'value'; field: string }
  | { kind: 'item'; item: string; key: ItemKey }
  | { kind: 'itemPick'; item: string; choice: string }
  | { kind: 'state'; key: string };

const ITEM_KEYS: ReadonlySet<string> = new Set<ItemKey>(['ref', 'name', 'qty', 'eq', 'att', 'note', 'in', 'wt', 'cost', 'box', 'base']);
const ITEM_PICK = /^o-([A-Za-z0-9_-]{1,40})$/;

/** Bedeutung eines Pfades – null für Unbekanntes (bleibt gespeichert, wird nur nicht gezeigt). */
export function parseCharPath(path: string): CharPath | null {
  if (path === P.name) return { kind: 'name' };
  if (path === P.image) return { kind: 'image' };
  if (path === P.notes) return { kind: 'notes' };
  const parts = path.split('/');
  if (parts[0] === 'v' && parts.length === 2 && parts[1]) return { kind: 'value', field: parts[1] };
  if (parts[0] === 'st' && parts.length === 2 && parts[1]) return { kind: 'state', key: parts[1] };
  if (parts[0] === 'inv' && parts.length === 3 && parts[1] && parts[2] && ITEM_KEYS.has(parts[2])) {
    return { kind: 'item', item: parts[1], key: parts[2] as ItemKey };
  }
  const pick = parts[0] === 'inv' && parts.length === 3 && parts[1] ? ITEM_PICK.exec(parts[2] ?? '') : null;
  if (pick && parts[1]) return { kind: 'itemPick', item: parts[1], choice: pick[1]! };
  return null;
}

// ---------------------------------------------------------------- Ansicht

/** Wert eines Feldes – gleich gebaut wie `StatValue` in domain/stats. */
export type SheetValue = string | number | { cur: number; max: number };

export interface InventoryItem {
  id: string;
  ref: string | null;
  name: string;
  qty: number;
  equipped: boolean;
  attuned: boolean;
  note: string;
  /** Kennung des Behälters, in dem der Gegenstand liegt; null = am Körper. */
  container: string | null;
  /** Eigenes Gewicht je Stück in kg; null = aus der Seite (bzw. unbekannt). */
  weight: number | null;
  /** Eigene Kosten als Text („15 GM“); '' = aus der Seite. */
  cost: string;
  /** Ausdrücklich Behälter (true) bzw. keiner (false); fehlt = nach Name und Inhalt erkannt. */
  box?: boolean;
  /** Gewählter Grundgegenstand (Seite einer Waffe bzw. Rüstung) einer magischen Waffe/Rüstung (`inv/<id>/base`). */
  base?: string;
  /** Wahlen am Exemplar (Baustein 'item'): Kennung der Wahl → gewählte Kennungen (`inv/<id>/o-<Wahl>`). */
  picks?: Record<string, string[]>;
}

/** Was der Bogen zeigt: Name, Bild (Prüfsumme beim Dienst), Notizen, Werte nach Feldkennung, Inventar, Laufendes. */
export interface CharView {
  name: string;
  image: string | null;
  notes: string;
  values: Record<string, SheetValue>;
  inventory: InventoryItem[];
  state: Record<string, Json>;
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** Ein Wert als Feldwert, sonst undefined (Grabstein, falsche Art). */
export function sheetValue(v: Json): SheetValue | undefined {
  if (typeof v === 'string' || isNum(v)) return v;
  if (v && typeof v === 'object' && !Array.isArray(v) && isNum(v['cur']) && isNum(v['max'])) return { cur: v['cur'], max: v['max'] };
  return undefined;
}

/**
 * Ansicht einer Figur. Unbekannte Pfade und Werte der falschen Art werden übergangen (sie bleiben in den Einträgen).
 * Gegenstände stehen in der Reihenfolge ihres ersten Eintrags; ein Gegenstand, dessen Einträge alle Grabsteine sind,
 * fehlt.
 */
export function viewOf(e: CharEntries): CharView {
  const view: CharView = { name: '', image: null, notes: '', values: {}, inventory: [], state: {} };
  const items = new Map<string, { first: Stamp; item: InventoryItem; live: boolean }>();
  for (const [path, entry] of Object.entries(e)) {
    const p = parseCharPath(path);
    if (!p) continue;
    const v = entry.v;
    switch (p.kind) {
      case 'name':
        if (typeof v === 'string') view.name = v;
        break;
      case 'image':
        if (typeof v === 'string' && v !== '') view.image = v;
        break;
      case 'notes':
        if (typeof v === 'string') view.notes = v;
        break;
      case 'value': {
        const sv = sheetValue(v);
        if (sv !== undefined) view.values[p.field] = sv;
        break;
      }
      case 'state':
        if (v !== null) view.state[p.key] = v;
        break;
      case 'item': {
        let it = items.get(p.item);
        if (!it) {
          it = { first: entry.s, item: { id: p.item, ref: null, name: '', qty: 1, equipped: false, attuned: false, note: '', container: null, weight: null, cost: '' }, live: false };
          items.set(p.item, it);
        } else if (compareStamp(entry.s, it.first) < 0) it.first = entry.s;
        if (v !== null) it.live = true;
        const item = it.item;
        if (p.key === 'name' && typeof v === 'string') item.name = v;
        else if (p.key === 'ref' && typeof v === 'string' && v !== '') item.ref = v;
        else if (p.key === 'qty' && isNum(v)) item.qty = v;
        else if (p.key === 'eq' && typeof v === 'boolean') item.equipped = v;
        else if (p.key === 'att' && typeof v === 'boolean') item.attuned = v;
        else if (p.key === 'note' && typeof v === 'string') item.note = v;
        else if (p.key === 'in' && typeof v === 'string' && v !== '' && v !== p.item) item.container = v;
        else if (p.key === 'wt' && isNum(v) && v >= 0) item.weight = v;
        else if (p.key === 'cost' && typeof v === 'string') item.cost = v;
        else if (p.key === 'box' && typeof v === 'boolean') item.box = v;
        else if (p.key === 'base' && typeof v === 'string' && v !== '') item.base = v;
        break;
      }
      case 'itemPick': {
        let it = items.get(p.item);
        if (!it) {
          it = { first: entry.s, item: { id: p.item, ref: null, name: '', qty: 1, equipped: false, attuned: false, note: '', container: null, weight: null, cost: '' }, live: false };
          items.set(p.item, it);
        } else if (compareStamp(entry.s, it.first) < 0) it.first = entry.s;
        // Eine Wahl allein macht keinen Gegenstand lebendig (nach dem Entfernen bleiben nur Grabsteine).
        if (Array.isArray(v)) {
          const ids = v.filter((x): x is string => typeof x === 'string' && x !== '');
          if (ids.length) it.item.picks = { ...(it.item.picks ?? {}), [p.choice]: ids };
        }
        break;
      }
    }
  }
  view.inventory = [...items.values()]
    .filter((x) => x.live)
    .sort((a, b) => compareStamp(a.first, b.first) || (a.item.id < b.item.id ? -1 : 1))
    .map((x) => x.item);
  return view;
}

/** Grabsteine für alle Einträge eines Gegenstands (Entfernen aus dem Inventar). */
export function removeItemEntries(e: CharEntries, itemId: string, s: Stamp): CharEntries {
  const out: CharEntries = {};
  const prefix = `inv/${itemId}/`;
  for (const [path, entry] of Object.entries(e)) if (path.startsWith(prefix) && entry.v !== null) out[path] = { v: null, s };
  return out;
}

// ---------------------------------------------------------------- Laden und Größe

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

export function isStamp(x: unknown): x is Stamp {
  return isObj(x) && isNum(x['at']) && Number.isInteger(x['n']) && (x['n'] as number) >= 0 && typeof x['by'] === 'string' && x['by'] !== '' && x['by'].length <= 64;
}

/** Ist das ein JSON-Wert (ohne Funktionen, Unendliches, zu tiefe Schachtelung)? */
export function isJson(x: unknown, depth = 0): x is Json {
  if (depth > 8) return false;
  if (x === null || typeof x === 'string' || typeof x === 'boolean') return true;
  if (typeof x === 'number') return Number.isFinite(x);
  if (Array.isArray(x)) return x.every((y) => isJson(y, depth + 1));
  if (isObj(x)) return Object.values(x).every((y) => isJson(y, depth + 1));
  return false;
}

/** Einträge aus der Datei oder vom Netz: nur gültige Pfade mit gültigem Wert und Stempel; null, wenn es kein Objekt ist. */
export function reviveEntries(raw: unknown): CharEntries | null {
  if (!isObj(raw)) return null;
  const out: CharEntries = {};
  for (const [path, entry] of Object.entries(raw)) {
    if (!isCharPath(path) || !isObj(entry) || !isStamp(entry['s']) || !('v' in entry) || !isJson(entry['v'])) continue;
    const s = entry['s'];
    out[path] = { v: entry['v'], s: { at: s.at, n: s.n, by: s.by } };
  }
  return out;
}

export function reviveCharDoc(raw: unknown): CharDoc | null {
  if (!isObj(raw)) return null;
  const e = reviveEntries(raw['e']);
  if (typeof raw['id'] !== 'string' || raw['id'] === '' || typeof raw['owner'] !== 'string' || !e) return null;
  const rev = isNum(raw['rev']) && raw['rev'] >= 0 ? Math.floor(raw['rev']) : 0;
  return { id: raw['id'], owner: raw['owner'], rev, e };
}

export function reviveLost(raw: unknown): LostValue | null {
  if (!isObj(raw) || typeof raw['path'] !== 'string' || !isStamp(raw['s']) || !isJson(raw['v']) || !isNum(raw['replacedAt'])) return null;
  return { path: raw['path'], v: raw['v'], s: raw['s'], replacedAt: raw['replacedAt'] };
}

/** Länge eines Textes in UTF-8-Bytes (ohne TextEncoder, damit es überall gleich rechnet). */
export function utf8Bytes(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        n += 4;
        i++;
      } else n += 3;
    } else n += 3;
  }
  return n;
}

/** Größe als JSON in Bytes – so, wie sie beim Dienst liegt bzw. über die Leitung geht. */
export const jsonBytes = (value: unknown): number => utf8Bytes(JSON.stringify(value) ?? '');

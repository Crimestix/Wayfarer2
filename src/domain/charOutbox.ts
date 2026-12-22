/**
 * Figuren auf einem Gerät der Spieler-App: der letzte Stand jeder Figur samt Ausgang (eigene Änderungen, die der Dienst
 * noch nicht bestätigt hat). Rein – Speichern (IndexedDB) und Senden liegen in spieler/.
 *
 * Erst ein ack leert den Ausgang; ein Stand vom Dienst erledigt nur, was dort schon gleich oder später steht.
 */
import type { Given } from './group';
import { compareStamp, entriesSince, jsonBytes, mergeEntries, sameJson, stampsOf, type CharEntries, type Json, type Stamp } from './charDoc';
import { GROUP_DOC, PUSH_LIMIT, type AckMessage, type CharMessage, type PushMessage, type RefusedMessage } from './playerProtocol';

/** Eine Figur, wie das Gerät sie kennt. */
export interface LocalChar {
  id: string;
  /** Kennung des Spielers, dem sie gehört. */
  owner: string;
  /** Stand beim Dienst, den dieses Gerät zuletzt ganz oder in Teilen bekommen hat (0 = noch nie). */
  rev: number;
  /** Gemischter Stand: was vom Dienst kam und eigene Änderungen. */
  e: CharEntries;
  /** Eigene Änderungen ohne Bestätigung. */
  outbox: CharEntries;
  /** Kennt der Dienst die Figur schon? Sonst geht der nächste push mit „create“. */
  known: boolean;
  /** Vom Dienst als zu groß abgelehnt (Pfad → Stempel des abgelehnten Werts): liegt nur auf diesem Gerät. */
  stuck?: Record<string, Stamp>;
  /** Der Tisch nahm die neue Figur nicht an (zu viele): sie liegt ganz auf diesem Gerät und wartet auf einen Platz. */
  held?: boolean;
  /** Menge oder Münzen, auf denen die offene eigene Änderung aufbaut (Pfad → Stand davor); siehe charCounts. */
  from?: Record<string, CountBase>;
  /** Offene Züge in die Gruppe: Pfad der Menge auf dem Bogen bzw. GIVEN_COINS → was hineinging. */
  given?: Record<string, Given[]>;
  /** Stand eines Textes, auf dem die offene eigene Änderung aufbaut (Pfad → Stempel; NEVER = es gab keinen). */
  base?: Record<string, Stamp>;
}

/** Zahl vor der offenen Änderung. `parts`: was der ganz entfernte Gegenstand war (falls er doch bleibt). */
export interface CountBase {
  n: number;
  s: Stamp;
  parts?: Record<string, Json>;
  /** Eigene Zwischenstände seither: Fehlte eine Bestätigung, steckt vielleicht schon einer davon im fremden Stand. */
  log?: { n: number; s: Stamp }[];
}

/**
 * Marke eines Geräts an der Figur, mit jeder Änderung an Mengen und Münzen neu gestempelt: Ihr Stempel beim Dienst sagt, bis
 * wohin die Änderungen dieses Geräts dort angekommen sind, auch wenn die Bestätigung verloren ging.
 */
export const deviceMark = (device: string): string => `dev/${device}`;
const LOG_MAX = 60;

const COIN_COUNT = /^st\/(cp|sp|ep|gp|pp)$/;
const ITEM_COUNT = /^(inv\/[^/]+\/)qty$/;
export const isCoinCount = (path: string): boolean => COIN_COUNT.test(path);
/** `inv/<id>/` zur Menge eines Gegenstands, sonst null. */
export const itemOfCount = (path: string): string | null => ITEM_COUNT.exec(path)?.[1] ?? null;

/** Menge bzw. Münzen an diesem Pfad: Entferntes zählt 0, ein Gegenstand ohne eigene Menge 1. */
export function countAt(e: CharEntries, path: string): number {
  const v = e[path]?.v;
  if (typeof v === 'number') return v;
  const item = itemOfCount(path);
  if (v !== undefined || item === null) return 0;
  return Object.entries(e).some(([p, x]) => p.startsWith(item) && x.v !== null) ? 1 : 0;
}

/** Stand davor festhalten, wenn eine Zahl zum ersten Mal seit der letzten Bestätigung geändert wird. */
function countBase(c: LocalChar, path: string, v: Json): CountBase | null {
  const item = itemOfCount(path);
  if ((item === null && !isCoinCount(path)) || isGroupDoc(c)) return null;
  const parts = item !== null && v === null ? Object.entries(c.e).flatMap(([p, x]): [string, Json][] => (p.startsWith(item) && p !== path && x.v !== null ? [[p, x.v]] : [])) : [];
  return { n: countAt(c.e, path), s: c.e[path]?.s ?? NEVER, ...(parts.length ? { parts: Object.fromEntries(parts) } : {}) };
}

/** Münzen eines Zugs in `given` (dieselbe Kennung wie in domain/group). */
const GIVEN_COINS = 'coin';

/** Stempel vor jedem echten: „hier stand noch nichts“. */
export const NEVER: Stamp = { at: 0, n: 0, by: '-' };

export const hasOutbox = (c: LocalChar): boolean => Object.keys(c.outbox).length > 0;

/** Wartet etwas auf die Bestätigung des Dienstes? Eine nicht angenommene Figur wartet auf einen Platz, nicht darauf. */
export const awaitsAck = (c: LocalChar): boolean => hasOutbox(c) && !c.held;

/** Eigene Änderung einarbeiten: in den Stand und in den Ausgang. */
export function withLocal(c: LocalChar, entries: CharEntries): LocalChar {
  const base: Record<string, Stamp> = { ...c.base };
  const from: Record<string, CountBase> = { ...c.from };
  for (const [path, entry] of Object.entries(entries)) {
    if (typeof entry.v === 'string' && !(path in c.outbox) && !base[path]) base[path] = c.e[path]?.s ?? NEVER;
    const count = countBase(c, path, entry.v);
    if (!count) continue;
    const had = path in c.outbox ? from[path] : count;
    if (!had) continue;
    const log = [...(had.log ?? []), { n: typeof entry.v === 'number' ? entry.v : 0, s: entry.s }].slice(-LOG_MAX);
    from[path] = { ...had, ...(count.parts ? { parts: count.parts } : {}), log };
  }
  return withBase({ ...c, e: mergeEntries(c.e, entries).merged, outbox: mergeEntries(c.outbox, entries).merged, from }, base);
}

/** Den gemeinsamen Stand nur für das behalten, was noch offen ist oder nur auf diesem Gerät liegt. */
function withBase(c: LocalChar, base: Record<string, Stamp> | undefined): LocalChar {
  const { base: _old, from, given, ...rest } = c;
  const open = (p: string): boolean => p in c.outbox || c.stuck?.[p] !== undefined;
  const keep = <T,>(all: Record<string, T> | undefined, is: (p: string) => boolean): Record<string, T> | undefined => {
    const left = Object.entries(all ?? {}).filter(([p]) => is(p));
    return left.length ? Object.fromEntries(left) : undefined;
  };
  const [b, f, g] = [keep(base, open), keep(from, open), keep(given, (p) => (p === GIVEN_COINS ? Object.keys(c.outbox).some(isCoinCount) : open(p)))];
  return { ...rest, ...(b ? { base: b } : {}), ...(f ? { from: f } : {}), ...(g ? { given: g } : {}) };
}

/** Offene Züge in die Gruppe dazumerken. */
export function withGiven(c: LocalChar, given: Record<string, Given> | undefined): LocalChar {
  if (!given || Object.keys(given).length === 0) return c;
  const all: Record<string, Given[]> = { ...c.given };
  for (const [p, g] of Object.entries(given)) all[p] = [...(all[p] ?? []), g];
  return withBase({ ...c, given: all }, c.base);
}

/** Der Tisch hat die Figur: sie wartet nicht mehr auf einen Platz. */
function accepted(c: LocalChar): LocalChar {
  const { held: _held, ...rest } = c;
  return { ...rest, known: true };
}

/**
 * Stand vom Dienst einarbeiten. Ein Ausgangseintrag ist erledigt, wenn der Dienst ihn selbst hat (gleicher Stempel)
 * oder später denselben Wert. Hat der Dienst später einen ANDEREN Wert, bleibt der Eintrag im Ausgang: er verliert
 * beim Dienst zwar, aber erst so erfährt der Spielleiter ihn (`lost`) und kann ihn im Verlauf zurückholen.
 */
export function withServer(c: LocalChar | null, m: CharMessage): LocalChar {
  if (!c) return { id: m.char, owner: m.owner, rev: m.rev, e: m.e, outbox: {}, known: true };
  const base = Object.fromEntries(Object.entries(c.base ?? {}).map(([p, s]) => [p, laterStamp(s, m.e[p]?.s)]));
  const next: LocalChar = {
    ...accepted(c),
    owner: m.owner,
    rev: Math.max(c.rev, m.rev),
    e: mergeEntries(c.e, m.e).merged,
    outbox: stillOpen(c.outbox, m.e),
    ...clearStuck(c.stuck, stampsOf(m.e)),
  };
  return withBase(next, base);
}

const laterStamp = (a: Stamp, b: Stamp | undefined): Stamp => (b && compareStamp(b, a) > 0 ? b : a);

/** Was der Dienst in diesem oder einem späteren Stand hat, liegt nicht mehr nur auf dem Gerät. */
function clearStuck(stuck: LocalChar['stuck'], have: Record<string, Stamp>): { stuck?: Record<string, Stamp> } {
  if (!stuck) return {};
  return { stuck: Object.fromEntries(Object.entries(stuck).filter(([p, s]) => !have[p] || compareStamp(s, have[p]) > 0)) };
}

function stillOpen(outbox: CharEntries, server: CharEntries): CharEntries {
  const out: CharEntries = {};
  for (const [path, entry] of Object.entries(outbox)) {
    const s = server[path];
    const order = s ? compareStamp(s.s, entry.s) : -1;
    const done = s !== undefined && (order === 0 || (order > 0 && sameJson(s.v, entry.v)));
    if (!done) out[path] = entry;
  }
  return out;
}

/**
 * Bestätigung: was der Dienst hat, verlässt den Ausgang. Der Stand (rev) bleibt – dazwischen Gewonnenes anderer kommt
 * erst mit `char`; sonst fehlte es nach dem nächsten sync.
 */
export function withAck(c: LocalChar, a: AckMessage): LocalChar {
  return withBase({ ...accepted(c), outbox: entriesSince(c.outbox, a.acked), ...clearStuck(c.stuck, a.acked) }, c.base);
}

/** Pfade, deren jetziger Wert nur auf diesem Gerät liegt (dem Dienst zu groß). */
export function stuckPaths(c: LocalChar): string[] {
  return Object.entries(c.stuck ?? {}).flatMap(([path, s]) => {
    const now = c.e[path];
    return now && compareStamp(now.s, s) === 0 && !(path in c.outbox) ? [path] : [];
  });
}

/**
 * Nach dem Verbinden: Abgelehntes, das für sich allein klein genug ist, noch einmal versuchen (die Figur kann seither
 * kleiner geworden sein). Ein einzelner zu langer Text bleibt liegen, bis er geändert wird.
 */
export function retryStuck(c: LocalChar): LocalChar {
  const again: CharEntries = {};
  for (const path of stuckPaths(c)) {
    const entry = c.e[path];
    if (entry && jsonBytes({ [path]: entry }) <= PUSH_LIMIT) again[path] = entry;
  }
  return Object.keys(again).length ? { ...c, outbox: mergeEntries(c.outbox, again).merged } : c;
}

/** Offene Einträge, die schon einzeln über der Grenze liegen: Der Dienst nähme sie nie an, sie gehen gar nicht erst hinaus. */
export const oversizePaths = (c: LocalChar): string[] => Object.entries(c.outbox).flatMap(([path, entry]) => (jsonBytes({ [path]: entry }) > PUSH_LIMIT ? [path] : []));

/** Leere Änderung: Der Dienst antwortet nur, ob es die Figur noch gibt ('missing') und wem sie gehört ('owner'). */
export const probeOf = (c: LocalChar): PushMessage => ({ t: 'push', char: c.id, e: {} });

/**
 * Abgelehnt. Fehlt die Figur beim Dienst ('missing'), geht beim nächsten Mal alles neu hinaus und legt sie wieder an –
 * die Kopie auf dem Gerät gilt. Führt sie ein anderer Spieler ('owner'), bleibt die Kopie samt Ausgang liegen, zählt
 * hier aber nicht mehr als eigene (owner ''). Hat der Spieler schon zu viele Figuren ('limit'), bleibt der ganze Ausgang
 * liegen und wartet auf einen Platz (held). Sonst (zu groß) bleiben die Pfade auf dem Gerät, verlassen aber den Ausgang,
 * damit sie nicht endlos wiederholt werden.
 */
export function withRefused(c: LocalChar, r: RefusedMessage): LocalChar {
  // Die Gruppe gehört allen und fehlt nie: nur „zu groß“ und Felder des Spielleiters können ihr passieren.
  if (isGroupDoc(c) && r.reason !== 'size' && r.reason !== 'level') return c;
  if (r.reason === 'missing') return reupload(c);
  if (r.reason === 'owner') return { ...accepted(c), owner: '' };
  if (r.reason === 'limit') return { ...c, known: false, held: true };
  const drop = new Set(r.paths.length ? r.paths : Object.keys(c.outbox));
  const outbox: CharEntries = {};
  for (const [p, entry] of Object.entries(c.outbox)) if (!drop.has(p)) outbox[p] = entry;
  if (r.reason === 'size') {
    const refused = Object.fromEntries(Object.entries(stampsOf(c.outbox)).filter(([p]) => drop.has(p)));
    return { ...c, outbox, stuck: { ...c.stuck, ...refused } };
  }
  if (r.reason !== 'level') return { ...c, outbox };
  // Aufstieg nicht freigegeben: die abgelehnten Stufen (`lvl/<n>`) verlassen auch den Stand, sonst zeigte das Gerät eine
  // Stufe, die Dienst und Weltwerk nie bekommen. rev 0 holt beim nächsten sync den ganzen Stand (auch einen älteren Wert
  // dieser Pfade). `gm/*` (nur beim Neuanlegen dabei) bleibt: es stammt ohnehin vom Spielleiter.
  const e: CharEntries = {};
  for (const [p, entry] of Object.entries(c.e)) if (!(drop.has(p) && /^lvl\//.test(p))) e[p] = entry;
  return { ...c, e, outbox, rev: 0 };
}

/** Der Dienst kennt die Figur nicht (mehr): alles noch einmal hinaus, mit „create“. */
export function reupload(c: LocalChar): LocalChar {
  return { ...c, known: false, outbox: mergeEntries(c.outbox, c.e).merged };
}

/** Die Gruppe (domain/group) läuft durch denselben Ausgang wie die Figuren, ist aber keine. */
export const isGroupDoc = (c: Pick<LocalChar, 'id'>): boolean => c.id === GROUP_DOC;

/** Die Gruppe auf einem Gerät, das noch nichts von ihr hat. `known`: Der Dienst legt sie von selbst an. */
export const emptyLocalGroup = (): LocalChar => ({ id: GROUP_DOC, owner: GROUP_DOC, rev: 0, e: {}, outbox: {}, known: true });

/**
 * Begrüßung: Der Dienst nennt seinen Stand der Gruppe. Ist er kleiner als der hiesige (neuer Tisch, geleert), geht alles
 * noch einmal hinaus und kommt ganz wieder her – Verschmelzen ist wiederholbar.
 */
export function groupAtHello(c: LocalChar, rev: number): LocalChar {
  return rev >= c.rev ? c : { ...c, rev: 0, outbox: mergeEntries(c.outbox, c.e).merged };
}

/** Was der Dienst (ganzer Stand `server`) von `own` noch nicht hat – gehört in den Ausgang (Weltwerk an einem anderen Tisch). */
export const lackingAt = (own: CharEntries, server: CharEntries): CharEntries => entriesSince(own, stampsOf(server));

/**
 * Eine Figur, die der Dienst noch nicht hat, geht immer ganz hinaus: Fehlt im Ausgang etwas (ältere Fassungen leerten ihn
 * bei zu vielen Figuren), kommt es wieder hinein. Zu lange Texte bleiben draußen.
 */
export function completeUnknown(c: LocalChar): LocalChar {
  if (c.known) return c;
  const missing: CharEntries = {};
  for (const [path, entry] of Object.entries(c.e)) if (!(path in c.outbox) && jsonBytes({ [path]: entry }) <= PUSH_LIMIT) missing[path] = entry;
  return Object.keys(missing).length ? { ...c, outbox: mergeEntries(c.outbox, missing).merged } : c;
}

/**
 * Einträge in Stücke teilen, von denen jedes als push unter `limit` Bytes bleibt. Ein einzelner Eintrag über der Grenze
 * bekommt ein eigenes Stück (der Dienst lehnt ihn dann ehrlich ab, statt dass er still fehlt).
 */
export function splitEntries(e: CharEntries, limit = PUSH_LIMIT): CharEntries[] {
  const room = limit - 200; // Platz für {t, char, create, …}
  const out: CharEntries[] = [];
  let cur: CharEntries = {};
  let size = 2;
  for (const [path, entry] of Object.entries(e)) {
    const bytes = jsonBytes(path) + jsonBytes(entry) + 2;
    if (size + bytes > room && Object.keys(cur).length) {
      out.push(cur);
      cur = {};
      size = 2;
    }
    cur[path] = entry;
    size += bytes;
  }
  if (Object.keys(cur).length) out.push(cur);
  return out;
}

/** Die push-Nachrichten für den Ausgang einer Figur (leer, wenn nichts offen ist). */
export function pushesOf(c: LocalChar): PushMessage[] {
  return splitEntries(c.outbox).map((e): PushMessage => (c.known ? { t: 'push', char: c.id, e } : { t: 'push', char: c.id, e, create: true }));
}

/** Spätester Stempel aller Figuren – die Uhr des Geräts muss danach liegen. */
export function latestStamp(chars: readonly LocalChar[]): Stamp | null {
  let best: Stamp | null = null;
  for (const c of chars) {
    for (const entry of Object.values(c.e)) {
      if (!best || compareStamp(entry.s, best) > 0) best = entry.s;
    }
  }
  return best;
}

/** Notfallkopie des Ausgangs einarbeiten (doppelt schadet nicht); fehlt die Figur ganz, entsteht sie aus der Kopie. */
export function withRescued(c: LocalChar | undefined, id: string, item: { owner: string; outbox: CharEntries }): LocalChar {
  if (c) return { ...c, e: mergeEntries(c.e, item.outbox).merged, outbox: mergeEntries(c.outbox, item.outbox).merged };
  if (id === GROUP_DOC) return { ...emptyLocalGroup(), e: item.outbox, outbox: item.outbox };
  return { id, owner: item.owner, rev: 0, e: item.outbox, outbox: item.outbox, known: false };
}

// ---------------------------------------------------------------- Mehrere Reiter desselben Geräts

/** Was aus `before` in `after` herausgefallen ist (bestätigt oder zurückgenommen), mit Stempel. */
export function goneSince(before: CharEntries | undefined, after: CharEntries): Record<string, Stamp> {
  const out: Record<string, Stamp> = {};
  for (const [path, entry] of Object.entries(before ?? {})) if (!(path in after)) out[path] = entry.s;
  return out;
}

/** Zwei Ausgänge verschmelzen; was `gone` nennt, fällt weg – außer es wurde seither noch einmal geändert. */
export const joinOutbox = (saved: CharEntries, own: CharEntries, gone: Record<string, Stamp>): CharEntries => entriesSince(mergeEntries(saved, own).merged, gone);

/**
 * Den Schritt `before` → `after` eines Reiters in den gemeinsamen Stand des Geräts (`saved`, vielleicht schon von einem
 * anderen Reiter weitergeschrieben) einarbeiten. Kein Reiter überschreibt so, was ein anderer geändert hat. Derselbe
 * Schritt gilt für die Kopie im Speicher eines anderen Reiters.
 */
export function mergeSaved(saved: LocalChar | null, before: LocalChar | null, after: LocalChar): LocalChar {
  if (!saved) return after;
  const freed = Object.fromEntries(Object.entries(before?.stuck ?? {}).filter(([p]) => !(p in (after.stuck ?? {}))));
  const { stuck = {} } = clearStuck({ ...saved.stuck, ...after.stuck }, freed);
  const out: LocalChar = {
    id: after.id,
    owner: before && before.owner === after.owner ? saved.owner : after.owner,
    // rev 0 heißt „alles neu holen“ und gilt auch für den gemeinsamen Stand.
    rev: before && after.rev < before.rev ? after.rev : Math.max(saved.rev, after.rev),
    e: joinOutbox(saved.e, after.e, goneSince(before?.e, after.e)),
    outbox: joinOutbox(saved.outbox, after.outbox, goneSince(before?.outbox, after.outbox)),
    known: before?.known && !after.known ? false : saved.known || after.known,
    from: { ...saved.from, ...after.from },
    given: after.given ?? saved.given ?? {},
  };
  if (Object.keys(stuck).length) out.stuck = stuck;
  if (!out.known && (after.held || (saved.held && !before?.held))) out.held = true;
  return withBase(out, { ...saved.base, ...after.base });
}

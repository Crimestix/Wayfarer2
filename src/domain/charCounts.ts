/**
 * Dieselbe Figur auf zwei Geräten: Mengen und Münzen auf dem Bogen sind Endstände, beim Verschmelzen gewönne der spätere –
 * und mit ihm ginge verloren, was das andere Gerät ausgab oder in die Gruppe legte. Darum rechnet ein Gerät seine noch
 * unbestätigten Änderungen als Unterschied auf den fremden Stand, sobald er ankommt (10 GM, hier 5 eingelegt, dort 2
 * ausgegeben → 3). Alte Apps sehen weiter ganz gewöhnliche Endstände.
 *
 * Reicht es nicht (beide brauchten dasselbe letzte Stück auf), geht das Fehlende wieder aus der Gruppe, wenn dieses Gerät es
 * dorthin gelegt hatte; sonst sagt ein ruhiger Hinweis, was fehlte.
 */
import { compareStamp, type CharEntries } from './charDoc';
import { countAt, deviceMark, isCoinCount, isGroupDoc, itemOfCount, withLocal, type CountBase, type LocalChar } from './charOutbox';
import { purseText, purseValue, spendCoins, type CoinKind, type Purse } from './coins';
import { charPurse, coinsOf, GIVEN_COINS, keyOf, takeBack, type Booker, type Given } from './group';
import type { CharMessage } from './playerProtocol';
import { COINS, removeItemChanges, type CharChanges } from './sheet';

export interface Rebased {
  /** Neue Endstände auf dem Bogen (mit einem frischen Stempel eintragen). */
  changes: CharChanges;
  /** Worauf sie jetzt aufbauen. */
  from: Record<string, CountBase>;
  /** Was aus der Gruppe zurückgebucht werden muss. */
  back: Given[];
  /** Kennzeichen des fremden Stands: Rechnen zwei Reiter dasselbe um, ist es dieselbe Rückbuchung. */
  key: string;
  /** Offene Züge danach. */
  given: Record<string, Given[]>;
  /** Hinweis für den Spieler; leer = alles ging auf. */
  text: string;
}

const KINDS: readonly CoinKind[] = COINS.map((c) => c.key);

/** Höchstens `n` von den offenen Zügen abziehen, die jüngsten zuerst. */
function reclaim(list: readonly Given[], n: number): { back: Given[]; left: Given[] } {
  // Zurückgenommene Züge (negativ) heben sich zuerst auf.
  const sums = new Map<string | null, number>();
  for (const g of list) sums.set(g.item, (sums.get(g.item) ?? 0) + g.n);
  const back: Given[] = [];
  const left: Given[] = [];
  let need = n;
  for (const [item, sum] of [...sums].reverse()) {
    const take = Math.min(need, Math.max(0, sum));
    need -= take;
    if (take > 0) back.push({ item, n: take });
    if (sum - take > 0) left.unshift({ item, n: sum - take });
  }
  return { back, left };
}

/**
 * Stand vom Dienst `m` trifft auf offene Änderungen. `old` = Stand dieses Geräts davor, `now` = nach `withServer`,
 * `device` = Kennung dieses Geräts in den Stempeln. null = nichts umzurechnen.
 */
export function rebaseCounts(old: LocalChar, m: CharMessage, now: LocalChar, device: string): Rebased | null {
  if (isGroupDoc(old)) return null;
  const foreign: { path: string; server: number; mine: number }[] = [];
  const from: Record<string, CountBase> = {};
  const stamps: string[] = [];
  const reached = m.full ? m.e[deviceMark(device)]?.s : undefined;
  for (const [path, base] of Object.entries(old.from ?? {})) {
    const theirs = m.e[path];
    // Der offene Wert, nicht der angezeigte: Ein anderer Reiter kann den fremden Stand schon hineingeschrieben haben.
    const own = old.outbox[path];
    if (!theirs || !own) continue;
    if (compareStamp(theirs.s, base.s) <= 0 || compareStamp(theirs.s, own.s) === 0) continue;
    const { log = [], ...rest } = base;
    from[path] = { ...rest, n: countAt(m.e, path), s: theirs.s };
    // Ein eigener Zwischenstand, dessen Bestätigung fehlte: er steckt in der jetzigen Zahl schon darin.
    if (theirs.s.by === device) {
      from[path].log = log.filter((x) => compareStamp(x.s, theirs.s) > 0);
      continue;
    }
    // Was von hier schon angekommen war, hat das andere Gerät mitgerechnet; offen ist nur der Rest.
    const arrived = reached ? log.filter((x) => compareStamp(x.s, reached) <= 0).at(-1) : undefined;
    foreign.push({ path, server: countAt(m.e, path), mine: countAt(old.outbox, path) - (arrived?.n ?? base.n) });
    stamps.push(`${path}:${theirs.s.at}.${theirs.s.n}.${theirs.s.by}`);
  }
  if (Object.keys(from).length === 0) return null;
  const changes: CharChanges = {};
  const back: Given[] = [];
  const given = { ...old.given };
  const missing: string[] = [];
  /** Steht im Stand oder noch im Ausgang etwas anderes? Dann neu eintragen, damit nichts Überholtes offen bleibt. */
  const differs = (path: string, v: number | null): boolean => now.e[path]?.v !== v || (path in now.outbox && now.outbox[path]?.v !== v);
  const claim = (key: string, n: number): number => {
    const r = reclaim(given[key] ?? [], n);
    back.push(...r.back);
    if (r.left.length) given[key] = r.left;
    else delete given[key];
    return n - r.back.reduce((sum, g) => sum + g.n, 0);
  };

  for (const { path, server, mine } of foreign) {
    const item = itemOfCount(path);
    if (item === null) continue;
    const id = item.slice(4, -1);
    const total = Math.max(0, server + mine);
    const short = Math.max(0, -(server + mine));
    if (short > 0 && claim(path, short) > 0) missing.push(`${short} × ${nameIn(old, item) || 'Gegenstand'}`);
    if (total === 0 && (server === 0 || countAt(old.outbox, path) === 0)) {
      Object.assign(changes, removeItemChanges(now.e, id));
      if (differs(path, null)) changes[path] = null;
      continue;
    }
    if (differs(path, total)) changes[path] = total;
    if (server > 0 && countAt(old.outbox, path) > 0) continue;
    // Eine Seite hatte ihn ganz entfernt, es bleibt aber etwas übrig: Name und Angaben gehören wieder dazu.
    for (const [p, v] of Object.entries({ ...old.from?.[path]?.parts, ...valuesIn(old.e, item), ...valuesIn(m.e, item) })) {
      if (p !== path && (now.e[p]?.v ?? null) === null) changes[p] = v;
    }
  }

  const coins = foreign.filter((f) => isCoinCount(f.path));
  if (coins.length) {
    const have = charPurse(now.e);
    const plus = { ...have };
    const minus: Purse = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
    for (const { path, server, mine } of coins) {
      const k = path.slice(3) as CoinKind;
      plus[k] = Math.max(0, server + mine);
      minus[k] = Math.max(0, -(server + mine));
    }
    // Fehlt nur eine Sorte, wird wie sonst gewechselt; sonst ist der Beutel leer und der Rest fehlt.
    const left = purseValue(plus) - purseValue(minus);
    const next = purseValue(minus) === 0 ? plus : left >= 0 ? (spendCoins(plus, minus) ?? coinsOf(left)) : coinsOf(0);
    if (left < 0) {
      const rest = claim(GIVEN_COINS, -left);
      if (rest > 0) missing.push(purseText(coinsOf(rest)));
    }
    for (const k of KINDS) if (have[k] !== next[k] || (`st/${k}` in from && differs(`st/${k}`, next[k] || null))) changes[`st/${k}`] = next[k] > 0 ? next[k] : null;
  }

  const lines: string[] = [];
  if (back.length) lines.push('Deine Figur wurde zugleich auf einem anderen Gerät geändert: Was dort schon weg war, liegt auch nicht mehr bei der Gruppe.');
  if (missing.length) lines.push(`Deine Figur wurde zugleich auf einem anderen Gerät geändert, und es reichte nicht für beides: ${missing.join(', ')} zu viel verbraucht. Schau kurz auf deinen Bogen.`);
  return { changes, from, back, key: stamps.sort().join('|'), given, text: lines.join(' ') };
}

/**
 * Steht im Stand schon ein fremder Wert über einer offenen Zahl (ein anderer Reiter nahm ihn an)? Dann als Nachricht für
 * `rebaseCounts` – der Dienst schickte ihn nicht noch einmal.
 */
export function overtaken(c: LocalChar): CharMessage | null {
  const e: CharEntries = {};
  for (const path of Object.keys(c.from ?? {})) {
    const [own, now] = [c.outbox[path], c.e[path]];
    if (own && now && compareStamp(now.s, own.s) > 0) e[path] = now;
  }
  return Object.keys(e).length ? { t: 'char', char: c.id, owner: c.owner, rev: c.rev, e, full: false } : null;
}

const valuesIn = (e: CharEntries, prefix: string): CharChanges => Object.fromEntries(Object.entries(e).flatMap(([p, x]) => (p.startsWith(prefix) && x.v !== null ? [[p, x.v]] : [])));
const nameIn = (c: LocalChar, item: string): string => {
  const v = c.e[`${item}name`]?.v ?? Object.entries(c.from ?? {}).find(([p]) => p.startsWith(item))?.[1].parts?.[`${item}name`];
  return typeof v === 'string' ? v : '';
};

/** Änderungen am Bogen mit der Marke des Geräts, sobald Mengen oder Münzen dabei sind (siehe deviceMark). */
export const withMark = (changes: CharChanges, device: string): CharChanges =>
  Object.keys(changes).some((p) => isCoinCount(p) || itemOfCount(p) !== null) ? { ...changes, [deviceMark(device)]: true } : changes;

/** Das Umgerechnete in den Stand des Geräts: `entries` = `changes`, frisch gestempelt. */
export function withRebased(now: LocalChar, r: Rebased, entries: CharEntries): LocalChar {
  return withLocal({ ...now, from: { ...now.from, ...r.from }, given: r.given }, entries);
}

/** Rückbuchungen aus der Gruppe zu `r.back`. */
export function backChanges(group: CharEntries, r: Pick<Rebased, 'back' | 'key'>, char: string, who: string): CharChanges {
  let n = 0;
  const b: Booker = { who, id: () => `b${keyOf('back', char, r.key, String(n++))}` };
  return r.back.reduce<CharChanges>((out, g) => ({ ...out, ...takeBack(group, g.item, g.n, b) }), {});
}

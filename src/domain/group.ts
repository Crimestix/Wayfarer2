/**
 * Die Gruppe: gemeinsames Inventar, Kasse, Notizen und Quests (Vertrag: docs/gruppe.md). Ein Dokument je Tisch, gebaut
 * wie eine Figur (Pfad → Wert mit Stempel). Wo zwei gleichzeitig ändern könnten, wird nichts überschrieben: Mengen und
 * Münzen sind **Buchungen**, der Bestand ist ihre Summe.
 *
 * Rein: Jede Eingabe wird zu Änderungen (`CharChanges`); stempeln, speichern und senden tut, wer sie weitergibt. Ein Zug
 * zwischen Bogen und Gruppe (`Transfer`) muss mit **einem gemeinsamen Stempel** und zusammen gespeichert werden.
 */
import { canonicalJson, compareStamp, jsonBytes, P, sameJson, viewOf, type CharEntries, type Entry, type InventoryItem, type Json, type Stamp } from './charDoc';
import type { CharDoc } from './charDoc';
import { purseText, purseValue, spendCoins, type CoinKind, type Purse } from './coins';
import { GROUP_DOC, GROUP_LIMIT } from './playerProtocol';
import type { RulesLookup } from './rulesPackage';
import { COINS, isItemId, itemChanges, removeItemChanges, type CharChanges } from './sheet';
import { itemPlayChanges, plainInventoryRows, type InventoryRow } from './sheetPlay';

export { GROUP_DOC };

/** Ein leerer Stand (nichts vom Dienst, nichts Eigenes). */
export const emptyGroup = (): CharDoc => ({ id: GROUP_DOC, owner: GROUP_DOC, rev: 0, e: {} });

/** Steht etwas darin? */
export const groupHasEntries = (e: CharEntries): boolean => Object.values(e).some((x) => x.v !== null);

export type QuestState = 'open' | 'active' | 'done' | 'failed';
export const QUEST_STATES: readonly { key: QuestState; label: string }[] = [
  { key: 'open', label: 'Offen' },
  { key: 'active', label: 'Läuft' },
  { key: 'done', label: 'Erledigt' },
  { key: 'failed', label: 'Gescheitert' },
];

export type NotePart = 'title' | 'text' | 'by' | 'pin';
export type QuestPart = 'title' | 'text' | 'state' | 'giver' | 'place' | 'reward' | 'by' | 'pin';
export type StepPart = 'text' | 'done' | 'by';

export const GP = {
  item: (id: string, key: string): string => `inv/${id}/${key}`,
  /** Freier Text „Getragen von“. */
  carrier: (id: string): string => `inv/${id}/who`,
  move: (item: string, booking: string): string => `mv/${item}/${booking}`,
  coin: (booking: string): string => `coin/${booking}`,
  note: (id: string, k: NotePart): string => `note/${id}/${k}`,
  quest: (id: string, k: QuestPart): string => `quest/${id}/${k}`,
  step: (quest: string, id: string, k: StepPart): string => `qstep/${quest}/${id}/${k}`,
} as const;

/** Wer bucht. `id` liefert neue Kennungen (Buchstaben, Ziffern, höchstens 40 Zeichen). */
export interface Booker {
  /** Name der Figur, sonst des Spielers bzw. „Spielleitung“. */
  who: string;
  id: () => string;
  /** Mit Gerät (`Stamp.by`) und Uhrzeit fallen schnelle − und + desselben Geräts zu einer Buchung zusammen. */
  device?: string;
  now?: number;
}

/** Was vom Bogen in die Gruppe ging: Stück eines Gegenstands der Gruppe bzw. Kupferwert in die Kasse (`item` null). */
export interface Given {
  item: string | null;
  n: number;
}

/** Unter diesem Schlüssel stehen in `Transfer.given` die Münzen (Gegenstände: Pfad ihrer Menge auf dem Bogen). */
export const GIVEN_COINS = 'coin';

/** Zwei Änderungen, die zusammengehören: am Bogen und in der Gruppe. */
export interface Transfer {
  char: CharChanges;
  group: CharChanges;
  /**
   * Was hineinging, je Menge auf dem Bogen. Merkt sich das Gerät, bis der Dienst den Bogen bestätigt: Hatte ein anderes
   * Gerät derselben Figur davon schon etwas verbraucht, geht das Fehlende wieder aus der Gruppe (`rebaseCounts`).
   */
  given?: Record<string, Given>;
}

/** Die Figur auf der anderen Seite eines Zugs. */
export interface TransferChar {
  id: string;
  e: CharEntries;
}

const WHO_MAX = 60;
const NOTE_MAX = 300;
/** So lange fallen schnelle Mengenänderungen desselben Geräts zusammen. */
const TAP_MS = 60_000;

const whoOf = (b: Booker): string => b.who.replace(/\s+/g, ' ').trim().slice(0, WHO_MAX);
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const whole = (n: number): number => (Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);
/** Summen von Buchungen ohne Rundungsrest. */
const exact = (n: number): number => Math.round(n * 1e6) / 1e6 || 0;
const textOf = (e: CharEntries, path: string): string => {
  const v = e[path]?.v;
  return typeof v === 'string' ? v : '';
};
const isObj = (v: Json | undefined): v is { [k: string]: Json } => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Kurze feste Kennung aus Teilen (FNV-1a, zweimal 32 Bit) – gleiche Teile, gleiche Kennung. */
export function keyOf(...parts: readonly string[]): string {
  const text = JSON.stringify(parts);
  const run = (seed: number): string => {
    let h = seed;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
    // Nachmischen, damit sich die beiden Läufe wirklich unterscheiden.
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
    return ((h ^ (h >>> 13)) >>> 0).toString(36).padStart(7, '0');
  };
  return `${run(0x811c9dc5)}${run(0x2f0b4c47)}`;
}

const newest = (stamps: Iterable<Stamp>): Stamp | null => {
  let best: Stamp | null = null;
  for (const s of stamps) if (!best || compareStamp(s, best) > 0) best = s;
  return best;
};
const stampKey = (s: Stamp | null): string => (s ? `${s.at}.${s.n}.${s.by}` : '-');

// ---------------------------------------------------------------- Buchungen lesen

interface Move {
  path: string;
  item: string;
  n: number;
  who: string;
  why: string;
  s: Stamp;
}

interface CoinMove {
  path: string;
  purse: Purse;
  who: string;
  why: string;
  note: string;
  /** Nur bei Anteilen: Runde, durch wie viele, wie viel für jeden. */
  share: { round: string; of: number; each: Purse } | null;
  s: Stamp;
}

const KINDS: readonly CoinKind[] = COINS.map((c) => c.key);
const noCoins = (): Purse => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
const byStamp = <T extends { s: Stamp; path: string }>(a: T, b: T): number => compareStamp(a.s, b.s) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

function movesOf(e: CharEntries): Map<string, Move[]> {
  const out = new Map<string, Move[]>();
  for (const [path, entry] of Object.entries(e)) {
    if (!path.startsWith('mv/') || !isObj(entry.v)) continue;
    const [, item, booking] = path.split('/');
    const n = entry.v['n'];
    if (!item || !booking || !isNum(n)) continue;
    const list = out.get(item) ?? [];
    list.push({ path, item, n, who: typeof entry.v['who'] === 'string' ? entry.v['who'] : '', why: typeof entry.v['why'] === 'string' ? entry.v['why'] : '', s: entry.s });
    out.set(item, list);
  }
  for (const list of out.values()) list.sort(byStamp);
  return out;
}

function coinMovesOf(e: CharEntries): CoinMove[] {
  const out: CoinMove[] = [];
  for (const [path, entry] of Object.entries(e)) {
    if (!path.startsWith('coin/') || !isObj(entry.v)) continue;
    const v = entry.v;
    const purseIn = (x: { [k: string]: Json }): Purse => {
      const out = noCoins();
      for (const k of KINDS) if (isNum(x[k])) out[k] = x[k];
      return out;
    };
    const str = (k: string): string => (typeof v[k] === 'string' ? v[k] : '');
    const share = str('why') === 'share' && str('round') && isNum(v['of']) && isObj(v['each']) ? { round: str('round'), of: Math.max(1, whole(v['of'])), each: purseIn(v['each']) } : null;
    out.push({ path, purse: purseIn(v), who: str('who'), why: str('why'), note: str('note'), share, s: entry.s });
  }
  return out.sort(byStamp);
}

const sumOf = (moves: readonly Move[] | undefined): number => exact((moves ?? []).reduce((n, m) => n + m.n, 0));

/** Menge eines Gegenstands: Summe seiner Buchungen (0 = nicht mehr in der Liste). */
export const itemQty = (e: CharEntries, id: string): number => sumOf(movesOf(e).get(id));

/** Stand der Gruppenkasse: Summe je Sorte. */
export function groupPurse(e: CharEntries): Purse {
  const out = noCoins();
  for (const m of coinMovesOf(e)) for (const k of KINDS) out[k] = exact(out[k] + m.purse[k]);
  return out;
}

/** Wessen Buchungen den Stand unter 0 drückten (in der Reihenfolge der Stempel). */
function overBy(moves: readonly { n: number; who: string }[]): string[] {
  const out: string[] = [];
  let sum = 0;
  for (const m of moves) {
    sum = exact(sum + m.n);
    if (m.n < 0 && sum < 0 && m.who && !out.includes(m.who)) out.push(m.who);
  }
  return out;
}

// ---------------------------------------------------------------- Ansicht

export interface GroupOver {
  /** So viel zu viel (positiv). */
  count: number;
  by: string[];
  /** „1 zu viel genommen – zuletzt von Rabe“ bzw. „einmal zu viel genommen“. */
  text: string;
}

/** Zeile wie auf dem Bogen (`item.qty` = Summe der Buchungen), dazu was nur die Gruppe kennt. */
export interface GroupItem extends InventoryRow {
  id: string;
  qty: number;
  /** „Getragen von“ (freier Text). */
  carrier: string;
  /** Unter 0: zwei nahmen dasselbe; sonst null. */
  over: GroupOver | null;
  /** Letzte Änderung (ms). */
  at: number;
}

export interface GroupNote {
  id: string;
  title: string;
  text: string;
  by: string;
  pinned: boolean;
  /** Letzte Änderung am Titel oder Text (ms). */
  at: number;
  /** Zum Anzeigen: Titel, sonst die erste Zeile, sonst „Ohne Titel“. */
  label: string;
  /** Anfang des Textes, eine Zeile. */
  excerpt: string;
}

export interface QuestStep {
  id: string;
  text: string;
  done: boolean;
}

export interface GroupQuest {
  id: string;
  title: string;
  label: string;
  text: string;
  state: QuestState;
  giver: string;
  place: string;
  reward: string;
  by: string;
  pinned: boolean;
  at: number;
  steps: QuestStep[];
  doneSteps: number;
}

export interface GroupLogEntry {
  key: string;
  at: number;
  who: string;
  kind: 'item' | 'coin';
  why: string;
  /** „3 × Fackel genommen“, „5 GM eingelegt“. */
  text: string;
  note: string;
}

export interface GroupView {
  /** Alles mit einer Menge ungleich 0, in der Reihenfolge des ersten Eintrags. `container` = Behälter in der Gruppe. */
  items: GroupItem[];
  /** Gesamtgewicht (kg, 2 Stellen). */
  weight: number;
  purse: Purse;
  /** Wert der Kasse in Kupfer. */
  purseValue: number;
  /** „3 GM, 5 SM“; leer = „nichts“. */
  purseText: string;
  /** Sorten unter 0; sonst null. */
  purseOver: { missing: Purse; by: string[]; text: string } | null;
  /** Angeheftete zuerst, sonst nach dem ersten Eintrag. */
  notes: GroupNote[];
  quests: GroupQuest[];
  /** Quests nach Stand: Läuft, Offen, Erledigt, Gescheitert (leere fehlen). */
  questGroups: { state: QuestState; label: string; quests: GroupQuest[] }[];
  /** Verlauf, das Neueste zuerst. */
  log: GroupLogEntry[];
  /** Wie voll der Platz der Gruppe beim Dienst ist. */
  room: GroupRoom;
}

export interface GroupRoom {
  /** 'near' = bald voll (Hinweis), 'full' = so voll, dass keine Züge zwischen Bogen und Gruppe mehr gehen. */
  state: 'ok' | 'near' | 'full';
  percent: number;
}

/** Ab hier ein ruhiger Hinweis, dass der Platz knapp wird. */
const ROOM_NEAR = 0.8;
/** So viel bleibt frei: Ein Zug, dessen eine Hälfte der Dienst ablehnt, ließe etwas verschwinden oder doppelt dastehen. */
const ROOM_KEEP = 30_000;

/** Platz der Gruppe beim Dienst. */
export function groupRoom(e: CharEntries): GroupRoom {
  const bytes = jsonBytes(e);
  return { state: bytes > GROUP_LIMIT - ROOM_KEEP ? 'full' : bytes > GROUP_LIMIT * ROOM_NEAR ? 'near' : 'ok', percent: Math.min(100, Math.floor((bytes / GROUP_LIMIT) * 100)) };
}

const byText = (who: readonly string[]): string => (who.length ? ` (${who.join(', ')})` : '');

/** Teile je Kennung: `<kopf>/<id>/<teil>` → id → teil → Eintrag. */
function partsOf(e: CharEntries, head: string): Map<string, Map<string, Entry>> {
  const out = new Map<string, Map<string, Entry>>();
  for (const [path, entry] of Object.entries(e)) {
    const p = path.split('/');
    if (p[0] !== head || p.length !== 3 || !p[1] || !p[2]) continue;
    const parts = out.get(p[1]) ?? new Map<string, Entry>();
    parts.set(p[2], entry);
    out.set(p[1], parts);
  }
  return out;
}

const firstOf = (parts: Iterable<Entry>): Stamp => {
  let best: Stamp | null = null;
  for (const x of parts) if (!best || compareStamp(x.s, best) < 0) best = x.s;
  return best ?? { at: 0, n: 0, by: '-' };
};

function ordered<T extends { id: string }>(list: { first: Stamp; item: T }[]): T[] {
  return list.sort((a, b) => compareStamp(a.first, b.first) || (a.item.id < b.item.id ? -1 : 1)).map((x) => x.item);
}
const pinnedFirst = <T extends { pinned: boolean }>(list: T[]): T[] => [...list.filter((x) => x.pinned), ...list.filter((x) => !x.pinned)];

const strIn = (parts: Map<string, Entry>, k: string): string => {
  const v = parts.get(k)?.v;
  return typeof v === 'string' ? v : '';
};
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();
const lastAt = (parts: Map<string, Entry>, keys: readonly string[]): number => Math.max(0, ...keys.flatMap((k) => parts.get(k)?.s.at ?? []));

function notesOf(e: CharEntries): GroupNote[] {
  const list: { first: Stamp; item: GroupNote }[] = [];
  for (const [id, parts] of partsOf(e, 'note')) {
    // Lebendig macht nur Geschriebenes: Kommt nach dem Entfernen noch ein Text an, ist die Notiz wieder da.
    if (typeof parts.get('title')?.v !== 'string' && typeof parts.get('text')?.v !== 'string') continue;
    const title = strIn(parts, 'title').trim();
    const text = strIn(parts, 'text');
    const line = oneLine(text.split('\n').find((l) => l.trim() !== '') ?? '');
    list.push({
      first: firstOf(parts.values()),
      item: { id, title, text, by: strIn(parts, 'by'), pinned: parts.get('pin')?.v === true, at: lastAt(parts, ['title', 'text']), label: title || line.slice(0, 60) || 'Ohne Titel', excerpt: oneLine(text).slice(0, 160) },
    });
  }
  return pinnedFirst(ordered(list));
}

const QUEST_WRITTEN: readonly QuestPart[] = ['title', 'text', 'giver', 'place', 'reward'];

function questsOf(e: CharEntries): GroupQuest[] {
  const steps = new Map<string, Map<string, Map<string, Entry>>>();
  for (const [path, entry] of Object.entries(e)) {
    const p = path.split('/');
    if (p[0] !== 'qstep' || p.length !== 4 || !p[1] || !p[2] || !p[3]) continue;
    const ofQuest = steps.get(p[1]) ?? new Map<string, Map<string, Entry>>();
    const parts = ofQuest.get(p[2]) ?? new Map<string, Entry>();
    parts.set(p[3], entry);
    ofQuest.set(p[2], parts);
    steps.set(p[1], ofQuest);
  }
  const list: { first: Stamp; item: GroupQuest }[] = [];
  for (const [id, parts] of partsOf(e, 'quest')) {
    if (!QUEST_WRITTEN.some((k) => typeof parts.get(k)?.v === 'string')) continue;
    const own = ordered(
      [...(steps.get(id) ?? [])].flatMap(([sid, sp]) => {
        const text = sp.get('text')?.v;
        return typeof text === 'string' ? [{ first: firstOf(sp.values()), item: { id: sid, text, done: sp.get('done')?.v === true } }] : [];
      }),
    );
    const title = strIn(parts, 'title').trim();
    const state = QUEST_STATES.find((s) => s.key === parts.get('state')?.v)?.key ?? 'open';
    list.push({
      first: firstOf(parts.values()),
      item: {
        id,
        title,
        label: title || 'Ohne Titel',
        text: strIn(parts, 'text'),
        state,
        giver: strIn(parts, 'giver'),
        place: strIn(parts, 'place'),
        reward: strIn(parts, 'reward'),
        by: strIn(parts, 'by'),
        pinned: parts.get('pin')?.v === true,
        at: lastAt(parts, [...QUEST_WRITTEN, 'state']),
        steps: own,
        doneSteps: own.filter((s) => s.done).length,
      },
    });
  }
  return pinnedFirst(ordered(list));
}

const ITEM_VERBS: Readonly<Record<string, string>> = { put: 'hineingelegt', take: 'genommen', new: 'dazugelegt', drop: 'entfernt', back: 'zurückgebucht (war am Bogen schon weg)' };
const COIN_VERBS: Readonly<Record<string, string>> = { put: 'eingelegt', take: 'entnommen', share: 'als Anteil genommen', new: 'eingenommen', spend: 'ausgegeben', set: 'ausgeglichen', back: 'zurückgebucht (war am Bogen schon weg)' };
const signed = (n: number): string => `${n < 0 ? '−' : '+'}${String(Math.abs(n)).replace('.', ',')}`;

const absPurse = (p: Purse): Purse => {
  const out = noCoins();
  for (const k of KINDS) out[k] = Math.abs(p[k]);
  return out;
};

/** Was mit einem Stempel zugleich gebucht wurde (Behälter samt Inhalt, mehrere Münzsorten), ist eine Zeile. */
function logOf(moves: ReadonlyMap<string, Move[]>, coins: readonly CoinMove[], nameOf: (item: string) => string): GroupLogEntry[] {
  const groups = new Map<string, { s: Stamp; who: string; why: string; note: string; items: Move[]; coins: CoinMove[] }>();
  const at = (m: Move | CoinMove, kind: string, note: string) => {
    const key = `${kind}:${stampKey(m.s)}:${m.why}:${m.who}:${note}`;
    const g = groups.get(key) ?? { s: m.s, who: m.who, why: m.why, note, items: [], coins: [] };
    groups.set(key, g);
    return g;
  };
  for (const list of moves.values()) for (const m of list) if (m.n !== 0 && m.why !== 'join') at(m, 'item', '').items.push(m);
  // Wechseln ändert den Wert nicht und steht neben der Buchung, die es brauchte.
  for (const m of coins) if (m.why !== 'swap') at(m, 'coin', m.note).coins.push(m);
  const out: { s: Stamp; entry: GroupLogEntry }[] = [];
  for (const [key, g] of groups) {
    let text: string;
    if (g.coins.length) {
      const sum = noCoins();
      for (const c of g.coins) for (const k of KINDS) sum[k] = exact(sum[k] + c.purse[k]);
      text = `${purseText(absPurse(sum))} ${COIN_VERBS[g.why] ?? 'gebucht'}`;
    } else {
      const verb = ITEM_VERBS[g.why];
      text = verb
        ? `${g.items.map((m) => (Math.abs(m.n) === 1 ? nameOf(m.item) : `${String(Math.abs(m.n)).replace('.', ',')} × ${nameOf(m.item)}`)).join(', ')} ${verb}`
        : g.items.map((m) => `${nameOf(m.item)}: Menge ${signed(m.n)}`).join(', ');
    }
    out.push({ s: g.s, entry: { key, at: g.s.at, who: g.who, kind: g.coins.length ? 'coin' : 'item', why: g.why, text, note: g.note } });
  }
  return out.sort((a, b) => compareStamp(b.s, a.s) || (a.entry.key < b.entry.key ? -1 : 1)).map((x) => x.entry);
}

const bareItem = (id: string): InventoryItem => ({ id, ref: null, name: '', qty: 0, equipped: false, attuned: false, note: '', container: null, weight: null, cost: '' });

/** Gegenstände mit ihrer Menge aus den Buchungen (auch solche mit 0). */
function stockOf(e: CharEntries, moves: ReadonlyMap<string, Move[]>): InventoryItem[] {
  const known = viewOf(e).inventory.map((it): InventoryItem => ({ ...it, qty: sumOf(moves.get(it.id)), equipped: false, attuned: false }));
  const ids = new Set(known.map((i) => i.id));
  // Buchungen ohne Angaben zum Gegenstand (Teile kamen noch nicht an): trotzdem zeigen.
  const bare = [...moves].flatMap(([id, list]) => (ids.has(id) ? [] : [{ ...bareItem(id), qty: sumOf(list) }]));
  return [...known, ...bare];
}

/** Alles fertig für die Oberfläche. `rules` gibt Titel, Gewicht und Kosten aus dem Regelwerk dazu. */
export function groupView(e: CharEntries, rules: Pick<RulesLookup, 'page'> | null = null): GroupView {
  const moves = movesOf(e);
  const stock = stockOf(e, moves);
  const byId = new Map(stock.map((x) => [x.id, x]));
  const nameOf = (id: string): string => {
    const it = byId.get(id);
    return it?.name.trim() || (it?.ref ? rules?.page(it.ref)?.title : undefined) || 'Gegenstand';
  };
  const at = new Map<string, number>();
  for (const [path, entry] of Object.entries(e)) {
    const p = path.split('/');
    if ((p[0] === 'inv' || p[0] === 'mv') && p[1]) at.set(p[1], Math.max(at.get(p[1]) ?? 0, entry.s.at));
  }
  const items = plainInventoryRows(
    stock.filter((i) => i.qty !== 0),
    rules,
  ).map((row): GroupItem => {
    const { id, qty } = row.item;
    const by = qty < 0 ? overBy(moves.get(id) ?? []) : [];
    const n = String(-qty).replace('.', ',');
    return {
      ...row,
      name: row.name || 'Gegenstand',
      id,
      qty,
      carrier: textOf(e, GP.carrier(id)),
      over: qty < 0 ? { count: -qty, by, text: `${qty === -1 ? 'Einmal' : `${n}-mal`} zu viel genommen${byText(by)}` } : null,
      at: at.get(id) ?? 0,
    };
  });
  const coins = coinMovesOf(e);
  const purse = groupPurse(e);
  let purseOver: GroupView['purseOver'] = null;
  if (KINDS.some((k) => purse[k] < 0)) {
    const missing = noCoins();
    for (const k of KINDS) missing[k] = Math.max(0, -purse[k]);
    const by = [...new Set(KINDS.flatMap((k) => (purse[k] < 0 ? overBy(coins.map((c) => ({ n: c.purse[k], who: c.who }))) : [])))];
    purseOver = { missing, by, text: `${purseText(missing)} zu viel entnommen${byText(by)}` };
  }
  const quests = questsOf(e);
  return {
    items,
    weight: Math.round(items.filter((i) => i.container === null).reduce((n, i) => n + i.totalWeight, 0) * 100) / 100,
    purse,
    purseValue: purseValue(purse),
    purseText: purseText(purse),
    purseOver,
    notes: notesOf(e),
    quests,
    questGroups: (['active', 'open', 'done', 'failed'] as const).flatMap((state) => {
      const own = quests.filter((q) => q.state === state);
      return own.length ? [{ state, label: QUEST_STATES.find((s) => s.key === state)?.label ?? '', quests: own }] : [];
    }),
    log: logOf(moves, coins, nameOf),
    room: groupRoom(e),
  };
}

// ---------------------------------------------------------------- Gegenstände

const booking = (n: number, b: Booker, why: string): Json => ({ n, who: whoOf(b), why });

/** Teile, die nicht mitwandern: Menge (Buchung), angelegt, eingestimmt, Platz, „Getragen von“. */
const STAYS: ReadonlySet<string> = new Set(['qty', 'eq', 'att', 'in', 'who']);

/** Alles am Exemplar, was mitwandert (Teil → Wert) – auch Teile, die diese Fassung nicht kennt. */
function traitsOf(e: CharEntries, id: string): Record<string, Json> {
  const prefix = `inv/${id}/`;
  const out: Record<string, Json> = {};
  for (const [path, entry] of Object.entries(e)) {
    const key = path.startsWith(prefix) ? path.slice(prefix.length) : '';
    const v = entry.v;
    if (!key || STAYS.has(key) || v === null || v === '' || (Array.isArray(v) && v.length === 0)) continue;
    out[key] = v;
  }
  return out;
}

/** Woran Gleiches erkannt wird; null = nie stapeln (eigene Notiz, namenlos). */
function likeness(traits: Record<string, Json>): string | null {
  if (typeof traits['note'] === 'string' && traits['note'].trim() !== '') return null;
  const { note: _note, name, ...rest } = traits;
  if (typeof name !== 'string' && typeof rest['ref'] !== 'string') return null;
  return canonicalJson({ ...rest, name: typeof name === 'string' ? oneLine(name).toLowerCase() : '' });
}

/** Behälter wirklich da? (Sonst liegt der Gegenstand obenauf.) */
const placeOf = (it: InventoryItem, all: readonly InventoryItem[]): string | null => (all.some((x) => x.id === it.container) ? it.container : null);

/**
 * Gleicher Gegenstand am selben Platz, auf den gestapelt werden kann. Einer, von dem zu viel genommen wurde (unter 0),
 * geht vor, gleich wo er liegt und auch mit Notiz: Wer sein Stück zurücklegt, gleicht ihn damit aus.
 */
function sameItem(e: CharEntries, stock: readonly InventoryItem[], traits: Record<string, Json>, into: string | null): InventoryItem | null {
  const all = canonicalJson(traits);
  const over = Object.keys(traits).length ? stock.find((it) => it.qty < 0 && canonicalJson(traitsOf(e, it.id)) === all) : undefined;
  if (over) return over;
  const like = likeness(traits);
  if (like === null) return null;
  return stock.find((it) => it.qty >= 1 && !it.equipped && !it.attuned && placeOf(it, stock) === into && likeness(traitsOf(e, it.id)) === like) ?? null;
}

/** Ein Gegenstand samt Inhalt (Behälter vor seinem Inhalt); jeder höchstens einmal, auch bei Kreisen. */
function withContents(stock: readonly InventoryItem[], root: InventoryItem): { it: InventoryItem; parent: string | null }[] {
  const out: { it: InventoryItem; parent: string | null }[] = [{ it: root, parent: null }];
  const seen = new Set([root.id]);
  for (let i = 0; i < out.length; i++) {
    const box = out[i]!.it;
    for (const it of stock) {
      if (it.container !== box.id || it.qty < 1 || seen.has(it.id)) continue;
      seen.add(it.id);
      out.push({ it, parent: box.id });
    }
  }
  return out;
}

const liveStock = (e: CharEntries): InventoryItem[] => stockOf(e, movesOf(e)).filter((i) => i.qty > 0);
/** Auch, wovon zu viel genommen wurde: darauf wird zuerst zurückgelegt. */
const targetStock = (e: CharEntries): InventoryItem[] => stockOf(e, movesOf(e)).filter((i) => i.qty !== 0);

function itemEntries(id: string, traits: Record<string, Json>, into: string | null): CharChanges {
  const out: CharChanges = {};
  for (const [key, v] of Object.entries(traits)) out[GP.item(id, key)] = v;
  if (into !== null) out[GP.item(id, 'in')] = into;
  return out;
}

/**
 * „In die Gruppe legen“: `qty` Stück vom Bogen (mehr als da ist: alles). Alles am Exemplar wandert mit, ein ganz gegebener
 * Behälter samt Inhalt; angelegt und eingestimmt enden. Gleiches stapelt. `into` = Behälter in der Gruppe. null = nichts
 * zu geben.
 */
export function giveItem(char: TransferChar, group: CharEntries, itemId: string, qty: number, b: Booker, into: string | null = null): Transfer | null {
  const inv = viewOf(char.e).inventory;
  const root = inv.find((i) => i.id === itemId);
  const have = whole(root?.qty ?? 0);
  const n = Math.min(have, whole(qty));
  if (!root || n < 1) return null;
  const stock = targetStock(group);
  const place = into !== null && stock.some((i) => i.id === into && i.qty > 0) ? into : null;
  const all = n === have ? withContents(inv, root) : [{ it: root, parent: null }];
  const given: Record<string, Given> = {};
  const out: Transfer = { char: {}, group: {}, given };
  const ids = new Map<string, string>();
  for (const { it, parent } of all) {
    const traits = traitsOf(char.e, it.id);
    const count = it === root ? n : whole(it.qty);
    const same = all.length === 1 ? sameItem(group, stock, traits, place) : null;
    const id = same?.id ?? b.id();
    ids.set(it.id, id);
    if (!same) Object.assign(out.group, itemEntries(id, traits, parent === null ? place : (ids.get(parent) ?? null)));
    out.group[GP.move(id, b.id())] = booking(count, b, 'put');
    // Die Menge steht immer dabei: Daran gleicht das Gerät ab, was ein anderes derselben Figur zugleich änderte.
    Object.assign(out.char, count === whole(it.qty) ? { ...removeItemChanges(char.e, it.id), [P.item(it.id, 'qty')]: null } : itemChanges(it.id, { qty: have - n }));
    given[P.item(it.id, 'qty')] = { item: id, n: count };
  }
  return out;
}

/**
 * „Zu mir nehmen“: `qty` Stück aus der Gruppe auf den Bogen (mehr als da ist: alles). Gegenstück zu `giveItem`; `into` =
 * Behälter auf dem Bogen. null = nichts mehr da.
 */
export function takeItem(char: TransferChar, group: CharEntries, itemId: string, qty: number, b: Booker, into: string | null = null): Transfer | null {
  const stock = liveStock(group);
  const root = stock.find((i) => i.id === itemId);
  const have = whole(root?.qty ?? 0);
  const n = Math.min(have, whole(qty));
  if (!root || n < 1) return null;
  const inv = viewOf(char.e).inventory;
  const place = into !== null && inv.some((i) => i.id === into) ? into : null;
  const all = n === have ? withContents(stock, root) : [{ it: root, parent: null }];
  const out: Transfer = { char: {}, group: {} };
  const ids = new Map<string, string>();
  for (const { it, parent } of all) {
    const traits = traitsOf(group, it.id);
    const count = it === root ? n : whole(it.qty);
    const same = all.length === 1 ? sameItem(char.e, inv, traits, place) : null;
    if (same) {
      out.char[P.item(same.id, 'qty')] = whole(same.qty) + count;
      out.group[GP.move(it.id, b.id())] = booking(-count, b, 'take');
      continue;
    }
    const id = b.id();
    ids.set(it.id, id);
    // Ohne jede Angabe bekäme der Bogen eine namenlose Zeile.
    const named = traits['name'] === undefined && traits['ref'] === undefined ? { ...traits, name: 'Gegenstand' } : traits;
    Object.assign(out.char, itemEntries(id, named, parent === null ? place : (ids.get(parent) ?? null)), { [P.item(id, 'qty')]: count });
    out.group[GP.move(it.id, b.id())] = booking(-count, b, 'take');
  }
  return out;
}

/**
 * Neuer Gegenstand in der Gruppe. `add` = Änderungen wie für den Bogen (`ItemSuggestion.add(id)`, `submitItemChanges`,
 * `addItemChanges`). Liegt Gleiches obenauf, kommt nur die Menge dazu. `qty` null = wie in `add`, sonst 1.
 */
export function addGroupItem(group: CharEntries, add: CharChanges, qty: number | null, b: Booker): CharChanges {
  const id = Object.keys(add).map((p) => /^inv\/([^/]+)\//.exec(p)?.[1]).find((x) => x !== undefined);
  if (!id || !isItemId(id)) return {};
  const given = add[P.item(id, 'qty')];
  const n = whole(qty ?? (isNum(given) ? given : 1)) || 1;
  const entries: CharEntries = {};
  for (const [path, v] of Object.entries(add)) entries[path] = { v, s: { at: 0, n: 0, by: '-' } };
  const traits = traitsOf(entries, id);
  if (Object.keys(traits).length === 0) return {};
  const same = sameItem(group, targetStock(group), traits, null);
  return { ...(same ? {} : itemEntries(id, traits, null)), [GP.move(same?.id ?? id, b.id())]: booking(n, b, 'new') };
}

export interface GroupItemEdit {
  name?: string;
  note?: string;
  /** Behälter in der Gruppe; null = obenauf. */
  container?: string | null;
  /** Eigenes Gewicht je Stück (kg); null = aus der Seite. */
  weight?: number | null;
  cost?: string;
  box?: boolean | null;
  /** „Getragen von“ (freier Text, leer löscht). */
  carrier?: string;
}

/** Angaben eines Gegenstands ändern (Menge: `setItemQty`). */
export function editGroupItem(id: string, change: GroupItemEdit): CharChanges {
  const { name, note, carrier, ...play } = change;
  const out: CharChanges = { ...itemChanges(id, { ...(name !== undefined ? { name } : {}), ...(note !== undefined ? { note } : {}) }), ...itemPlayChanges(id, play) };
  delete out[P.item(id, 'eq')];
  if (carrier !== undefined) out[GP.carrier(id)] = oneLine(carrier) === '' ? null : oneLine(carrier).slice(0, WHO_MAX);
  return out;
}

/**
 * Änderungen aus einem Fenster des Bogens (Grundgegenstand, Wahlen, Notiz …) für die Gruppe übersetzen: Menge wird zur
 * Buchung, angelegt und eingestimmt fallen weg.
 */
export function fromSheetItem(group: CharEntries, changes: CharChanges, b: Booker): CharChanges {
  const out: CharChanges = {};
  for (const [path, v] of Object.entries(changes)) {
    const m = /^inv\/([^/]+)\/([^/]+)$/.exec(path);
    if (!m || m[2] === 'eq' || m[2] === 'att') continue;
    if (m[2] === 'qty') Object.assign(out, isNum(v) ? setItemQty(group, m[1]!, v, b) : {});
    else out[path] = v;
  }
  return out;
}

/** Menge setzen: bucht den Unterschied. Auf 0 = entfernen. */
export function setItemQty(group: CharEntries, id: string, qty: number, b: Booker): CharChanges {
  const moves = movesOf(group).get(id) ?? [];
  const diff = exact(whole(qty) - sumOf(moves));
  if (diff === 0) return {};
  const last = moves[moves.length - 1];
  const again = last && last.why === 'set' && last.who === whoOf(b) && b.device !== undefined && last.s.by === b.device && b.now !== undefined && b.now - last.s.at < TAP_MS;
  if (again) {
    const n = exact(last.n + diff);
    return { [last.path]: n === 0 ? null : booking(n, b, 'set') };
  }
  if (whole(qty) === 0) return zeroItem(group, id, b, 'drop');
  return { [GP.move(id, b.id())]: booking(diff, b, 'set') };
}

/** Auf 0 buchen. Dieselbe Kennung bei gleichem Stand: Tun es zwei zugleich, zählt es einmal. */
function zeroItem(group: CharEntries, id: string, b: Booker, why: 'drop' | 'set'): CharChanges {
  const moves = movesOf(group).get(id) ?? [];
  const sum = sumOf(moves);
  if (sum === 0) return {};
  return { [GP.move(id, `z${keyOf('zero', id, String(sum), stampKey(newest(moves.map((m) => m.s))))}`)]: booking(-sum, b, why) };
}

/** Aus der Gruppe entfernen (verbraucht, verkauft). Inhalt eines Behälters bleibt und liegt danach obenauf. */
export const dropGroupItem = (group: CharEntries, id: string, b: Booker): CharChanges => zeroItem(group, id, b, 'drop');

/** „Ist geklärt“ bei einer Menge unter 0: bucht auf 0. */
export const settleItem = (group: CharEntries, id: string, b: Booker): CharChanges => (itemQty(group, id) < 0 ? zeroItem(group, id, b, 'set') : {});

/** Zurückbuchen, was am Bogen schon weg war, als es in die Gruppe ging (`Given`). `n` = Stück bzw. Kupferwert. */
export function takeBack(group: CharEntries, item: string | null, n: number, b: Booker): CharChanges {
  if (n <= 0) return {};
  if (item !== null) return { [GP.move(item, b.id())]: booking(-n, b, 'back') };
  const want = coinsOf(n);
  const minus = noCoins();
  for (const k of KINDS) minus[k] = -want[k];
  return { ...swapBooking(swapFor(group, want) ?? noCoins(), b), [GP.coin(b.id())]: coinBooking(minus, b, 'back') };
}

/** Kann diese Zeile mit einer anderen zusammengelegt werden? Gleicher Name, gleiche Seite und Wahlen, höchstens eine Notiz. */
export function joinTargets(group: CharEntries, id: string, rules: Pick<RulesLookup, 'page'> | null = null): InventoryItem[] {
  const stock = liveStock(group);
  const own = stock.find((i) => i.id === id);
  if (!own) return [];
  const label = (i: InventoryItem): string => oneLine(i.name || (i.ref ? (rules?.page(i.ref)?.title ?? '') : '')).toLowerCase();
  const fixed = (i: InventoryItem): string => canonicalJson({ base: i.base ?? '', ...(i.picks ?? {}) });
  const name = label(own);
  if (!name) return [];
  return stock.filter((i) => {
    if (i.id === id || label(i) !== name || fixed(i) !== fixed(own)) return false;
    if (i.ref !== null && own.ref !== null && i.ref !== own.ref) return false;
    const [a, c] = [own.note.trim(), i.note.trim()];
    // Eine Hülle gehört nie in sich selbst.
    return (a === '' || c === '' || a === c) && i.container !== id && own.container !== i.id;
  });
}

/**
 * Zwei Zeilen zusammenlegen: Alles aus `from` kommt zu `into`, fehlende Angaben und der Inhalt eines Behälters gehen mit.
 * Die Kennungen folgen aus dem Stand von `from` – legen zwei zugleich zusammen, zählt es einmal.
 */
export function joinItems(group: CharEntries, from: string, into: string, b: Booker): CharChanges {
  const stock = liveStock(group);
  const [a, to] = [stock.find((i) => i.id === from), stock.find((i) => i.id === into)];
  if (!a || !to || from === into) return {};
  const moves = movesOf(group).get(from) ?? [];
  const key = `j${keyOf('join', from, into, String(a.qty), stampKey(newest(moves.map((m) => m.s))))}`;
  const out: CharChanges = { [GP.move(from, key)]: booking(-a.qty, b, 'join'), [GP.move(into, key)]: booking(a.qty, b, 'join') };
  const have = traitsOf(group, into);
  for (const [k, v] of Object.entries(traitsOf(group, from))) if (have[k] === undefined) out[GP.item(into, k)] = v;
  if (textOf(group, GP.carrier(into)) === '' && textOf(group, GP.carrier(from)) !== '') out[GP.carrier(into)] = textOf(group, GP.carrier(from));
  for (const i of stock) if (i.container === from) out[GP.item(i.id, 'in')] = into;
  return out;
}

// ---------------------------------------------------------------- Münzen

/** Kupferwert als GM, SM und KM. */
export const coinsOf = (cp: number): Purse => {
  const n = whole(cp);
  return { ...noCoins(), gp: Math.floor(n / 100), sp: Math.floor((n % 100) / 10), cp: n % 10 };
};

const cleanPurse = (p: Purse): Purse => {
  const out = noCoins();
  for (const k of KINDS) out[k] = whole(p[k]);
  return out;
};

/** Münzen auf dem Bogen. */
export function charPurse(e: CharEntries): Purse {
  const out = noCoins();
  for (const k of KINDS) {
    const v = e[P.state(k)]?.v;
    if (isNum(v)) out[k] = Math.max(0, v);
  }
  return out;
}

function coinBooking(p: Purse, b: Booker, why: string, note = '', extra: Record<string, Json> = {}): Json {
  const out: Record<string, Json> = {};
  for (const k of KINDS) if (p[k] !== 0) out[k] = p[k];
  const text = oneLine(note).slice(0, NOTE_MAX);
  return { ...out, who: whoOf(b), why, ...(text ? { note: text } : {}), ...extra };
}

function sheetPurseChanges(have: Purse, next: Purse): CharChanges {
  const out: CharChanges = {};
  for (const k of KINDS) if (have[k] !== next[k]) out[P.state(k)] = next[k] > 0 ? next[k] : null;
  return out;
}

const only = (k: CoinKind, n: number): Purse => ({ ...noCoins(), [k]: n });

/** Münzen vom Bogen in die Gruppenkasse (fehlt eine Sorte, wird gewechselt). null = so viel ist nicht da. */
export function giveCoins(char: TransferChar, purse: Purse, b: Booker, note = ''): Transfer | null {
  const give = cleanPurse(purse);
  if (purseValue(give) === 0) return null;
  const have = charPurse(char.e);
  const left = spendCoins(have, give);
  if (!left) return null;
  const group: CharChanges = {};
  for (const k of KINDS) if (give[k]) group[GP.coin(b.id())] = coinBooking(only(k, give[k]), b, 'put', note);
  return { char: sheetPurseChanges(have, left), group, given: { [GIVEN_COINS]: { item: null, n: purseValue(give) } } };
}

/** Wechseln in der Kasse, damit `want` sortenrein herausgeht: Unterschied je Sorte (Wert 0); null = reicht nicht. */
function swapFor(group: CharEntries, want: Purse): Purse | null {
  const have = groupPurse(group);
  if (KINDS.every((k) => want[k] === 0 || have[k] >= want[k])) return noCoins();
  const next = spendCoins(cleanPurse(have), want);
  if (!next) return null;
  const out = noCoins();
  for (const k of KINDS) out[k] = next[k] - whole(have[k]) + want[k];
  return out;
}

const swapBooking = (swap: Purse, b: Booker): CharChanges => (KINDS.some((k) => swap[k] !== 0) ? { [GP.coin(b.id())]: coinBooking(swap, b, 'swap') } : {});

/** Münzen aus der Gruppenkasse auf den Bogen. null = so viel ist nicht da. */
export function takeCoins(char: TransferChar, group: CharEntries, purse: Purse, b: Booker, why: 'take' | 'share' = 'take', extra: Record<string, Json> = {}): Transfer | null {
  const want = cleanPurse(purse);
  const swap = purseValue(want) === 0 ? null : swapFor(group, want);
  if (!swap) return null;
  const have = charPurse(char.e);
  const next = { ...have };
  const out: CharChanges = swapBooking(swap, b);
  for (const k of KINDS) {
    if (!want[k]) continue;
    next[k] += want[k];
    out[GP.coin(b.id())] = coinBooking(only(k, -want[k]), b, why, '', extra);
  }
  return { char: sheetPurseChanges(have, next), group: out };
}

/** Kasse ohne Bogen: Einnahme (Beute) oder Ausgabe (Wirtshaus). Ausgabe null = so viel ist nicht da. */
export function bookCoins(group: CharEntries, way: 'in' | 'out', purse: Purse, b: Booker, note = ''): CharChanges | null {
  const amount = cleanPurse(purse);
  if (purseValue(amount) === 0) return null;
  if (way === 'in') return { [GP.coin(b.id())]: coinBooking(amount, b, 'new', note) };
  const swap = swapFor(group, amount);
  if (!swap) return null;
  const minus = noCoins();
  for (const k of KINDS) minus[k] = -amount[k];
  return { ...swapBooking(swap, b), [GP.coin(b.id())]: coinBooking(minus, b, 'spend', note) };
}

/** „Ist geklärt“ bei Sorten unter 0: bucht sie auf 0. */
export function settlePurse(group: CharEntries, b: Booker): CharChanges {
  const purse = groupPurse(group);
  const plus = noCoins();
  for (const k of KINDS) plus[k] = Math.max(0, -purse[k]);
  if (purseValue(plus) === 0) return {};
  return { [GP.coin(`z${keyOf('zero', canonicalJson(purse), stampKey(newest(coinMovesOf(group).map((m) => m.s))))}`)]: coinBooking(plus, b, 'set') };
}

/** Eine laufende Teilung: Wer als Erster nahm, legte fest, durch wie viele und wie viel jeder bekommt. */
export interface ShareRound {
  id: string;
  by: string;
  of: number;
  each: Purse;
  /** „20 GM“ */
  eachText: string;
  /** Wer seinen Anteil schon hat. */
  taken: string[];
}

export interface EqualShare {
  /** Der eigene Anteil je Sorte (abgerundet; was nicht aufgeht, bleibt in der Kasse). */
  share: Purse;
  text: string;
  /** Durch so viele wird geteilt. */
  parts: number;
  /** Man selbst hat ihn in dieser Teilung schon. */
  already: boolean;
  /** Die laufende Teilung; null = der eigene Anteil beginnt eine neue. */
  round: ShareRound | null;
  /** Man teilt durch eine andere Zahl als der Erste. */
  differs: boolean;
}

/**
 * Die laufende Teilung: Betrag und Teiler stehen in der ersten Buchung, was danach in die Kasse kommt, gehört zur nächsten.
 * Sie endet, wenn so viele genommen haben oder kein ganzer Anteil mehr in der Kasse liegt.
 */
export function shareRound(group: CharEntries): ShareRound | null {
  const rounds = new Map<string, ShareRound>();
  for (const m of coinMovesOf(group)) {
    if (!m.share) continue;
    const r = rounds.get(m.share.round) ?? { id: m.share.round, by: m.who, of: m.share.of, each: m.share.each, eachText: purseText(m.share.each), taken: [] };
    if (!r.taken.includes(m.who)) r.taken.push(m.who);
    rounds.set(r.id, r);
  }
  const last = [...rounds.values()].at(-1);
  if (!last || last.taken.length >= last.of) return null;
  return purseValue(cleanPurse(groupPurse(group))) >= purseValue(last.each) ? last : null;
}

const minPurse = (a: Purse, b: Purse): Purse => {
  const out = noCoins();
  for (const k of KINDS) out[k] = Math.min(a[k], b[k]);
  return out;
};

/**
 * „Gleich aufteilen“: nur der eigene Anteil. Läuft eine Teilung, gilt ihr Anteil; mit einer anderen Zahl (`parts`) rechnet
 * sie auf dem Ganzen, das noch da ist oder schon genommen wurde. `fresh` = eine neue Teilung beginnen.
 */
export function equalShare(group: CharEntries, parts: number, who: string, fresh = false): EqualShare {
  const count = Math.max(1, whole(parts));
  const round = fresh ? null : shareRound(group);
  const now = cleanPurse(groupPurse(group));
  const already = round !== null && round.taken.includes(oneLine(who).slice(0, WHO_MAX));
  if (round && round.of === count) return { share: round.each, text: round.eachText, parts: count, already, round, differs: false };
  const pool = { ...now };
  if (round) for (const m of coinMovesOf(group)) if (m.share?.round === round.id) for (const k of KINDS) pool[k] += Math.max(0, -m.purse[k]);
  const each = noCoins();
  for (const k of KINDS) each[k] = Math.floor(pool[k] / count);
  const share = minPurse(each, now);
  return { share, text: purseText(share), parts: count, already, round, differs: round !== null };
}

/**
 * Durch wie viele geteilt wird, solange niemand etwas anderes wählt: die Zahl der laufenden Teilung, die zuletzt selbst
 * gewählte, die Spieler am Tisch, sonst 4. Ein Tisch, der erst einen Spieler kennt, ist kein Vorschlag (durch 1 nähme alles).
 */
export const defaultParts = (running: number | undefined, saved: number | null, players: number | null | undefined): number => running ?? saved ?? (players && players > 1 ? players : 4);

/** Den eigenen Anteil auf den Bogen nehmen; null = es ist nichts zu teilen. */
export function takeShare(char: TransferChar, group: CharEntries, parts: number, b: Booker, fresh = false): Transfer | null {
  const s = equalShare(group, parts, b.who, fresh);
  // Beginnen zwei ohne Netz vom selben Stand aus, ist es dieselbe Teilung.
  const id = s.round?.id ?? `t${keyOf('share', stampKey(newest(coinMovesOf(group).map((m) => m.s))))}`;
  const each: Record<string, Json> = {};
  for (const k of KINDS) if (s.share[k]) each[k] = s.share[k];
  return takeCoins(char, group, s.share, b, 'share', { round: id, of: s.parts, each });
}

// ---------------------------------------------------------------- Notizen und Quests

const flag = (on: boolean): Json => (on ? true : null);

/** Neue Notiz (Titel und Text dürfen leer sein). */
export function newNote(id: string, b: Booker, note: { title?: string; text?: string } = {}): CharChanges {
  if (!isItemId(id)) return {};
  return { [GP.note(id, 'title')]: oneLine(note.title ?? ''), [GP.note(id, 'text')]: note.text ?? '', [GP.note(id, 'by')]: whoOf(b) };
}

export function editNote(id: string, change: { title?: string; text?: string; pinned?: boolean }): CharChanges {
  const out: CharChanges = {};
  if (change.title !== undefined) out[GP.note(id, 'title')] = oneLine(change.title);
  if (change.text !== undefined) out[GP.note(id, 'text')] = change.text;
  if (change.pinned !== undefined) out[GP.note(id, 'pin')] = flag(change.pinned);
  return out;
}

function dropPrefix(e: CharEntries, prefix: string): CharChanges {
  const out: CharChanges = {};
  for (const [path, entry] of Object.entries(e)) if (path.startsWith(prefix) && entry.v !== null) out[path] = null;
  return out;
}

/** Notiz entfernen („Rückgängig“: `undoChanges`). */
export const removeNote = (e: CharEntries, id: string): CharChanges => dropPrefix(e, `note/${id}/`);

/** Neue Quest; der Titel genügt (ohne ihn: nichts). */
export function newQuest(id: string, title: string, b: Booker): CharChanges {
  if (!isItemId(id) || oneLine(title) === '') return {};
  return { [GP.quest(id, 'title')]: oneLine(title), [GP.quest(id, 'by')]: whoOf(b) };
}

export interface QuestEdit {
  title?: string;
  text?: string;
  state?: QuestState;
  giver?: string;
  place?: string;
  reward?: string;
  pinned?: boolean;
}

/** Quest ändern. Ein leerer Titel wird nicht übernommen, andere leere Felder löschen. */
export function editQuest(id: string, change: QuestEdit): CharChanges {
  const out: CharChanges = {};
  if (change.title !== undefined && oneLine(change.title) !== '') out[GP.quest(id, 'title')] = oneLine(change.title);
  if (change.text !== undefined) out[GP.quest(id, 'text')] = change.text === '' ? null : change.text;
  if (change.state !== undefined) out[GP.quest(id, 'state')] = change.state;
  for (const k of ['giver', 'place', 'reward'] as const) {
    const v = change[k];
    if (v !== undefined) out[GP.quest(id, k)] = oneLine(v) === '' ? null : oneLine(v);
  }
  if (change.pinned !== undefined) out[GP.quest(id, 'pin')] = flag(change.pinned);
  return out;
}

/** Quest samt Schritten entfernen („Rückgängig“: `undoChanges`). */
export const removeQuest = (e: CharEntries, id: string): CharChanges => ({ ...dropPrefix(e, `quest/${id}/`), ...dropPrefix(e, `qstep/${id}/`) });

/** Neuer Schritt; leer = nichts. `by` hält zugleich die Reihenfolge fest, wenn Text und Haken sich ändern. */
export function addStep(quest: string, id: string, text: string, b: Booker): CharChanges {
  if (!isItemId(id) || oneLine(text) === '') return {};
  return { [GP.step(quest, id, 'text')]: oneLine(text), [GP.step(quest, id, 'by')]: whoOf(b) };
}

/** Schritt ändern oder abhaken; leerer Text entfernt ihn. */
export function editStep(quest: string, id: string, change: { text?: string; done?: boolean }): CharChanges {
  const out: CharChanges = {};
  if (change.text !== undefined) {
    const t = oneLine(change.text);
    out[GP.step(quest, id, 'text')] = t === '' ? null : t;
  }
  if (change.done !== undefined) out[GP.step(quest, id, 'done')] = flag(change.done);
  return out;
}

export const removeStep = (e: CharEntries, quest: string, id: string): CharChanges => dropPrefix(e, `qstep/${quest}/${id}/`);

// ---------------------------------------------------------------- Rückgängig

const nowIs = (now: CharEntries, path: string, v: Json): boolean => sameJson(now[path]?.v ?? null, v);

/**
 * Rückgängig: `before` = Stand vor den Änderungen, `now` = jetziger. Was seither jemand anders weitergeschrieben hat,
 * bleibt. Buchungen fallen ganz weg (als wären sie nie gewesen). Die Angaben eines damit neu angelegten Gegenstands bleiben
 * stehen: Ohne Buchung ist er nicht zu sehen, und hat ihn inzwischen jemand anders gebucht (vielleicht noch unterwegs
 * hierher), behält er seinen Namen.
 */
export function undoChanges(before: CharEntries, changes: CharChanges, now: CharEntries): CharChanges {
  const out: CharChanges = {};
  const idsAt = (head: string, paths: readonly string[]): Set<string> => new Set(paths.flatMap((p) => (p.startsWith(head) ? (p.split('/')[1] ?? []) : [])));
  const booked = idsAt('mv/', Object.keys(changes));
  const known = idsAt('inv/', Object.keys(before));
  for (const [path, v] of Object.entries(changes)) {
    const old = before[path]?.v ?? null;
    if (!nowIs(now, path, v) || sameJson(old, v)) continue;
    const item = old === null ? /^inv\/([^/]+)\//.exec(path)?.[1] : undefined;
    if (item && booked.has(item) && !known.has(item)) continue;
    out[path] = old;
  }
  return out;
}

/**
 * Einen Zug zwischen Bogen und Gruppe rückgängig machen – ganz oder gar nicht. null = geht nicht mehr: Bogen oder Buchung
 * haben sich seither geändert, oder jemand hat davon schon genommen.
 */
export function undoTransfer(before: { char: CharEntries; group: CharEntries }, t: Transfer, now: { char: CharEntries; group: CharEntries }): Transfer | null {
  if (!Object.entries(t.char).every(([p, v]) => nowIs(now.char, p, v))) return null;
  if (!Object.entries(t.group).every(([p, v]) => !isBooking(p) || nowIs(now.group, p, v))) return null;
  const group = undoChanges(before.group, t.group, now.group);
  const next: CharEntries = { ...now.group };
  for (const [p, v] of Object.entries(group)) next[p] = { v, s: next[p]?.s ?? { at: 0, n: 0, by: '-' } };
  const items = new Set(Object.keys(t.group).flatMap((p) => /^mv\/([^/]+)\//.exec(p)?.[1] ?? []));
  const after = movesOf(next);
  if ([...items].some((id) => sumOf(after.get(id)) < 0 && itemQty(now.group, id) >= 0)) return null;
  const [was, will] = [groupPurse(now.group), groupPurse(next)];
  if (KINDS.some((k) => will[k] < 0 && will[k] < was[k])) return null;
  const given = Object.fromEntries(Object.entries(t.given ?? {}).map(([p, g]) => [p, { item: g.item, n: -g.n }]));
  return { char: undoChanges(before.char, t.char, now.char), group, ...(t.given ? { given } : {}) };
}

// ---------------------------------------------------------------- Beschriftung

/** Buchung (`mv/…`, `coin/…`)? Verdrängte Buchungen sind Doppel desselben Zugs und gehören in keinen Verlauf. */
export const isBooking = (path: string): boolean => /^(mv|coin)\//.test(path);

const PART_LABELS: Readonly<Record<string, string>> = {
  title: 'Titel', text: 'Text', by: 'angelegt von', pin: 'angeheftet', state: 'Stand', giver: 'Auftraggeber', place: 'Ort', reward: 'Belohnung', done: 'erledigt',
  ref: 'Verweis', name: 'Name', note: 'Notiz', in: 'liegt in', wt: 'Gewicht', cost: 'Kosten', box: 'Behälter', base: 'Grundgegenstand', who: 'Getragen von',
};

/** Beschriftung eines Pfades der Gruppe für den Verlauf in Weltwerk („Quest · Der Turm · Belohnung“). */
export function groupPathLabel(path: string, e: CharEntries): string {
  const [head = '', id = '', part = '', sub = ''] = path.split('/');
  const label = (k: string): string => PART_LABELS[k] ?? (k.startsWith('o-') ? 'Wahl' : k);
  const title = (h: string): string => oneLine(textOf(e, `${h}/${id}/title`)) || 'Ohne Titel';
  switch (head) {
    case 'coin':
      return 'Gruppenkasse';
    case 'mv':
      return `Gruppe · ${textOf(e, `inv/${id}/name`).trim() || 'Gegenstand'} · Menge`;
    case 'inv':
      return `Gruppe · ${textOf(e, `inv/${id}/name`).trim() || 'Gegenstand'} · ${label(part)}`;
    case 'note':
      return `Notiz · ${title('note')} · ${label(part)}`;
    case 'quest':
      return `Quest · ${title('quest')} · ${label(part)}`;
    case 'qstep':
      return `Quest · ${title('quest')} · Schritt · ${label(sub)}`;
    default:
      return path;
  }
}

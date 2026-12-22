/**
 * Figuren auf dem Gerät: der letzte Stand jeder Figur samt Ausgang (eigene Änderungen, die der Dienst noch nicht
 * bestätigt hat). Liegt in IndexedDB, damit die App ohne Netz den letzten Stand zeigt und nichts verliert. Erst ein
 * ack leert den Ausgang.
 *
 * Zusätzlich liegt der Ausgang als Notfallkopie im localStorage: der wird sofort (synchron) geschrieben, IndexedDB
 * erst einen Augenblick später. Schließt das iPhone die App genau dazwischen, ist die Änderung trotzdem noch da.
 * Doppelt einfließen schadet nicht – das Verschmelzen ist idempotent.
 *
 * Mehrere Reiter desselben Geräts teilen sich beides. Darum wird nie überschrieben, sondern jeder Schritt eines Reiters
 * in das Gespeicherte eingearbeitet (mergeSaved) und den anderen Reitern gemeldet (BroadcastChannel).
 */
import { isStamp, reviveEntries, type CharEntries, type Stamp } from '../src/domain/charDoc';
import { goneSince, joinOutbox, mergeSaved, withRescued, type LocalChar } from '../src/domain/charOutbox';
import type { TextConflict } from '../src/domain/charTexts';
import { isImageHash, reviveCharacterFieldSet, type CharacterFieldSet, type ShownItem } from '../src/domain/playerProtocol';

// Das Rechnen (Ausgang, ack, Ablehnung, Bündel) steht rein in src/domain/charOutbox.ts.
export { awaitsAck, completeUnknown, hasOutbox, latestStamp, mergeSaved, oversizePaths, probeOf, pushesOf, retryStuck, stuckPaths, withAck, withLocal, withRefused, withServer, type LocalChar } from '../src/domain/charOutbox';

/** Was das Gerät zum Tisch merkt: Bogen, Name, Abweichung der Uhr, das Gezeigte und verdrängte eigene Texte. */
export interface TableCache {
  fieldSet: CharacterFieldSet | null;
  name: string;
  /** Dienstzeit minus Gerätezeit (ms), aus dem letzten hello. */
  offset: number;
  /** Zuletzt Gezeigtes; undefined = dieses Gerät war noch nie am Tisch. */
  shown?: ShownItem | null;
  past: ShownItem[];
  /** Verdrängte eigene Texte, über die der Spieler noch nicht entschieden hat. */
  conflicts: TextConflict[];
}

// ---------------------------------------------------------------- IndexedDB

const DB_NAME = 'weltwerk-spieler';
const CHARS = 'figur';
const TABLES = 'tisch';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function db(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(DB_NAME, 1);
    } catch {
      resolve(null);
      return;
    }
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(CHARS)) d.createObjectStore(CHARS);
      if (!d.objectStoreNames.contains(TABLES)) d.createObjectStore(TABLES);
    };
    req.onsuccess = () => resolve(req.result);
    // Ohne IndexedDB (privates Fenster, alter Browser) läuft die App weiter, nur ohne Stand ohne Netz.
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
  return dbPromise;
}

const prefix = (table: string, player: string): string => `${table}/${player}/`;

function reviveLocalChar(raw: unknown): LocalChar | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const e = reviveEntries(r['e']);
  const outbox = reviveEntries(r['outbox']);
  if (typeof r['id'] !== 'string' || typeof r['owner'] !== 'string' || typeof r['rev'] !== 'number' || !e || !outbox) return null;
  const c: LocalChar = { id: r['id'], owner: r['owner'], rev: r['rev'], e, outbox, known: r['known'] === true };
  const stuck = reviveStamps(r['stuck']);
  if (Object.keys(stuck).length) c.stuck = stuck;
  const base = reviveStamps(r['base']);
  if (Object.keys(base).length) c.base = base;
  if (r['held'] === true && !c.known) c.held = true;
  return c;
}

function reviveStamps(raw: unknown): Record<string, Stamp> {
  if (!raw || typeof raw !== 'object') return {};
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter((x): x is [string, Stamp] => isStamp(x[1])));
}

function reviveShown(raw: unknown): ShownItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r['id'] !== 'string' || typeof r['title'] !== 'string' || typeof r['at'] !== 'number') return null;
  const image = r['image'];
  return { id: r['id'], title: r['title'], image: typeof image === 'string' && isImageHash(image) ? image : null, at: r['at'] };
}

function reviveConflict(raw: unknown): TextConflict | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r['char'] !== 'string' || typeof r['path'] !== 'string' || typeof r['mine'] !== 'string') return null;
  return { char: r['char'], path: r['path'], mine: r['mine'], ...(r['other'] === true ? { other: true } : {}) };
}

const listOf = <T,>(raw: unknown, revive: (x: unknown) => T | null): T[] => (Array.isArray(raw) ? raw.flatMap((x) => revive(x) ?? []) : []);

/** Alle Figuren dieses Spielers an diesem Tisch (ohne Speicher: keine). */
export async function loadChars(table: string, player: string): Promise<LocalChar[]> {
  const d = await db();
  const fromDb = d
    ? await new Promise<LocalChar[]>((resolve) => {
        try {
          const p = prefix(table, player);
          const req = d.transaction(CHARS, 'readonly').objectStore(CHARS).getAll(IDBKeyRange.bound(p, `${p}￿`));
          req.onsuccess = () => resolve((req.result as unknown[]).flatMap((x) => reviveLocalChar(x) ?? []));
          req.onerror = () => resolve([]);
        } catch {
          resolve([]);
        }
      })
    : [];
  return withRescue(table, player, fromDb);
}

// ---------------------------------------------------------------- Andere Reiter desselben Geräts

interface TabStep {
  scope: string;
  before: LocalChar | null;
  after: LocalChar;
}

let channel: BroadcastChannel | null = null;
/** Ein Kanal je Reiter: die eigenen Meldungen kommen so nicht zurück. */
function tabs(): BroadcastChannel | null {
  if (!channel && typeof BroadcastChannel !== 'undefined') channel = new BroadcastChannel('weltwerk-spieler');
  return channel;
}

/** Schritte der anderen Reiter an diesen Figuren hören; liefert das Abmelden. */
export function onOtherTab(table: string, player: string, run: (before: LocalChar | null, after: LocalChar) => void): () => void {
  const c = tabs();
  if (!c) return () => undefined;
  const listen = (e: MessageEvent<TabStep>) => {
    const after = e.data?.scope === prefix(table, player) ? reviveLocalChar(e.data.after) : null;
    if (after) run(reviveLocalChar(e.data.before), after);
  };
  c.addEventListener('message', listen);
  return () => c.removeEventListener('message', listen);
}

/**
 * Den Schritt `before` → `c` einer Figur speichern (IndexedDB), die Notfallkopie des Ausgangs sofort nachführen und
 * die anderen Reiter benachrichtigen. `before` = Stand dieses Reiters davor (null = neu).
 */
export function saveChar(table: string, player: string, before: LocalChar | null, c: LocalChar): void {
  writeRescue(table, player, before, c);
  const step: TabStep = { scope: prefix(table, player), before, after: c };
  tabs()?.postMessage(step);
  void db().then((d) => {
    if (!d) return;
    try {
      // Lesen und Schreiben in einem Vorgang: Dazwischen kommt kein anderer Reiter.
      const store = d.transaction(CHARS, 'readwrite').objectStore(CHARS);
      const key = `${prefix(table, player)}${c.id}`;
      const req = store.get(key);
      req.onsuccess = () => store.put(mergeSaved(reviveLocalChar(req.result), before, c), key);
    } catch {
      // Speicher voll oder gesperrt: die Notfallkopie hält den Ausgang.
    }
  });
}

export async function loadTable(table: string, player: string): Promise<TableCache | null> {
  const d = await db();
  if (!d) return null;
  return new Promise((resolve) => {
    try {
      const req = d.transaction(TABLES, 'readonly').objectStore(TABLES).get(`${table}/${player}`);
      req.onsuccess = () => {
        const r = req.result as Record<string, unknown> | undefined;
        if (!r || typeof r !== 'object') return resolve(null);
        resolve({
          fieldSet: r['fieldSet'] ? reviveCharacterFieldSet(r['fieldSet']) : null,
          name: typeof r['name'] === 'string' ? r['name'] : '',
          offset: typeof r['offset'] === 'number' && Number.isFinite(r['offset']) ? r['offset'] : 0,
          ...('shown' in r && r['shown'] !== undefined ? { shown: reviveShown(r['shown']) } : {}),
          past: listOf(r['past'], reviveShown),
          conflicts: listOf(r['conflicts'], reviveConflict),
        });
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function saveTable(table: string, player: string, t: TableCache): void {
  void db().then((d) => {
    if (!d) return;
    try {
      d.transaction(TABLES, 'readwrite').objectStore(TABLES).put(t, `${table}/${player}`);
    } catch {
      // Nur ein Zwischenspeicher – beim nächsten hello kommt alles neu.
    }
  });
}

// ---------------------------------------------------------------- Notfallkopie des Ausgangs (localStorage)

const RESCUE_KEY = 'weltwerk.spieler.ausgang';

interface RescueItem {
  owner: string;
  known: boolean;
  outbox: CharEntries;
}

function readRescue(): Record<string, RescueItem> {
  try {
    const raw = JSON.parse(localStorage.getItem(RESCUE_KEY) ?? '{}') as unknown;
    if (!raw || typeof raw !== 'object') return {};
    const out: Record<string, RescueItem> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (!v || typeof v !== 'object') continue;
      const r = v as Record<string, unknown>;
      const outbox = reviveEntries(r['outbox']);
      if (outbox && typeof r['owner'] === 'string') out[k] = { owner: r['owner'], known: r['known'] === true, outbox };
    }
    return out;
  } catch {
    return {};
  }
}

function writeRescue(table: string, player: string, before: LocalChar | null, c: LocalChar): void {
  try {
    const all = readRescue();
    const key = `${prefix(table, player)}${c.id}`;
    // Auch hier: was ein anderer Reiter offen hat, bleibt stehen.
    const outbox = joinOutbox(all[key]?.outbox ?? {}, c.outbox, goneSince(before?.outbox, c.outbox));
    if (Object.keys(outbox).length === 0) {
      if (!(key in all)) return;
      delete all[key];
    } else all[key] = { owner: c.owner, known: c.known, outbox };
    localStorage.setItem(RESCUE_KEY, JSON.stringify(all));
  } catch {
    // Voll: IndexedDB hält den Ausgang.
  }
}

/** Notfallkopien in die Figuren aus IndexedDB einarbeiten; fehlt eine Figur dort ganz, entsteht sie aus der Kopie. */
function withRescue(table: string, player: string, chars: LocalChar[]): LocalChar[] {
  const p = prefix(table, player);
  const byId = new Map(chars.map((c) => [c.id, c]));
  for (const [key, item] of Object.entries(readRescue())) {
    if (!key.startsWith(p)) continue;
    const id = key.slice(p.length);
    byId.set(id, withRescued(byId.get(id), id, item));
  }
  return [...byId.values()];
}

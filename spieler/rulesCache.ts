/**
 * Regelwerk des Tisches auf dem Gerät: die Freigabe kommt mit hello bzw. der Nachricht 'rules', die Stücke holt die App
 * beim Dienst (`regeln/<hash>`, gzip, Prüfsumme der gepackten Bytes) und hebt sie entpackt in IndexedDB auf. Ohne Netz
 * gilt die zuletzt gemerkte Freigabe des Tisches – der Charakterbau geht dann trotzdem.
 *
 * Lesen und Prüfen des Inhalts steht rein in src/domain/rulesClient.ts.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { reviveRelease } from '../src/domain/rulesRelease';
import { chunkHashOf, reviveRulesChunk, reviveRulesIndex, rulesBlobUrl, unusedBlobs } from '../src/domain/rulesClient';
import { rulesRetryDelay } from '../src/domain/playerSession';
import { rulesLookup, type RulesChunk, type RulesIndex, type RulesLookup, type RulesRelease, type RulesText } from '../src/domain/rulesPackage';
import { fetchWithin, type PlayerInvite } from './session';

export type RulesStatus = 'unknown' | 'none' | 'loading' | 'ready' | 'error';

export interface RulesView {
  /** unknown = noch keine Antwort und nichts gemerkt; none = nicht freigegeben. */
  status: RulesStatus;
  release: RulesRelease | null;
  index: RulesIndex | null;
  lookup: RulesLookup | null;
  error: string;
  /** Eine neue Freigabe ist seit dem Öffnen angekommen („Regelwerk aktualisiert“). */
  updated: boolean;
  /** Gleich noch einmal laden (Knopf bei status 'error'); von selbst versucht es die App ohnehin weiter. */
  retry: () => void;
  /** Text einer Seite: undefined = lädt noch (löst das Laden aus), null = keiner. */
  text: (pageId: string) => RulesText | null | undefined;
}

// ---------------------------------------------------------------- IndexedDB

const DB_NAME = 'weltwerk-regeln';
const BLOBS = 'blob';
const RELEASES = 'freigabe';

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
      if (!d.objectStoreNames.contains(BLOBS)) d.createObjectStore(BLOBS);
      if (!d.objectStoreNames.contains(RELEASES)) d.createObjectStore(RELEASES);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
  return dbPromise;
}

function idb<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest | null): Promise<T | undefined> {
  return db().then(
    (d) =>
      new Promise<T | undefined>((resolve) => {
        if (!d) return resolve(undefined);
        try {
          const req = run(d.transaction(store, mode).objectStore(store));
          if (!req) return resolve(undefined);
          req.onsuccess = () => resolve(req.result as T);
          req.onerror = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      }),
  );
}

const getBlob = (hash: string) => idb<unknown>(BLOBS, 'readonly', (s) => s.get(hash));
const putBlob = (hash: string, value: unknown) => idb<unknown>(BLOBS, 'readwrite', (s) => s.put(value, hash));
const blobKeys = () => idb<IDBValidKey[]>(BLOBS, 'readonly', (s) => s.getAllKeys());
const allReleases = () => idb<unknown[]>(RELEASES, 'readonly', (s) => s.getAll());

async function storedRelease(table: string): Promise<RulesRelease | null | undefined> {
  const raw = await idb<unknown>(RELEASES, 'readonly', (s) => s.get(table));
  if (raw === undefined) return undefined;
  return raw === null ? null : reviveRelease(raw);
}

const rememberRelease = (table: string, r: RulesRelease | null) => idb<unknown>(RELEASES, 'readwrite', (s) => s.put(r, table));

/**
 * Zuletzt vollständig geladene Freigabe des Tisches (eigener Schlüssel). Sie bleibt, wenn der Spielleiter die Freigabe
 * zurückzieht oder eine neue nicht ankommt: Bogen und Nachlesen rechnen dann damit weiter, und cleanup lässt ihre
 * Stücke liegen (cleanup schont alles, was irgendeine gemerkte Freigabe nennt).
 */
const goodKey = (table: string): string => `${table}#geladen`;

async function lastGood(table: string): Promise<{ release: RulesRelease; index: RulesIndex } | null> {
  const r = await storedRelease(goodKey(table));
  if (!r) return null;
  const raw = await getBlob(r.index);
  const index = raw === undefined ? null : reviveRulesIndex(raw);
  return index ? { release: r, index } : null;
}

/** Was keine gemerkte Freigabe mehr nennt, darf weg (das Gerät wird nicht voller und voller). */
async function cleanup(): Promise<void> {
  const keys = (await blobKeys()) ?? [];
  const releases = ((await allReleases()) ?? []).map((r) => (r === null ? null : reviveRelease(r)));
  const drop = unusedBlobs(
    keys.filter((k): k is string => typeof k === 'string'),
    releases,
  );
  for (const h of drop) await idb<unknown>(BLOBS, 'readwrite', (s) => s.delete(h));
}

// ---------------------------------------------------------------- Netz

const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

class LoadError extends Error {}

/** Frist für ein Stück samt Inhalt (bis 1 MB, auch über schwaches Netz). */
const BLOB_MS = 60_000;
const NO_NET = 'Ohne Verbindung lässt sich das Regelwerk nicht laden. Es geht weiter, sobald der Tisch erreichbar ist.';

/** Einen Blob holen, Prüfsumme prüfen, entpacken und als JSON lesen. */
async function fetchBlob(invite: PlayerInvite, hash: string): Promise<unknown> {
  let r: Response;
  try {
    r = await fetchWithin(BLOB_MS, rulesBlobUrl(invite, hash));
  } catch {
    throw new LoadError(NO_NET);
  }
  if (r.status === 403) throw new LoadError('Der Tisch gibt das Regelwerk gerade nicht heraus (neue Freigabe unterwegs?).');
  if (r.status === 404) throw new LoadError('Ein Teil des Regelwerks fehlt beim Tisch. Bitte den Spielleiter, es neu freizugeben.');
  if (!r.ok) throw new LoadError('Das Regelwerk ließ sich nicht laden. Später noch einmal versuchen.');
  const bytes = await r.arrayBuffer().then(
    (b) => new Uint8Array(b),
    () => {
      throw new LoadError(NO_NET);
    },
  );
  // Prüfsumme der gepackten Bytes. Ohne sichere Verbindung (Test im Heimnetz über http) kennt der Browser kein
  // crypto.subtle – dann ohne Prüfung (die Bytes kamen direkt vom eigenen Tisch).
  if (globalThis.crypto?.subtle) {
    const sum = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
    if (sum !== hash) throw new LoadError('Das Regelwerk kam beschädigt an. Später noch einmal versuchen.');
  }
  if (typeof DecompressionStream === 'undefined') throw new LoadError('Dieser Browser kann das Regelwerk nicht entpacken. Bitte den Browser bzw. iOS aktualisieren.');
  const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new LoadError('Das Regelwerk ließ sich nicht lesen.');
  }
}

/** Aus dem Gerät, sonst vom Dienst (und dann aufheben). */
async function blob(invite: PlayerInvite, hash: string): Promise<unknown> {
  const have = await getBlob(hash);
  if (have !== undefined) return have;
  const fresh = await fetchBlob(invite, hash);
  await putBlob(hash, fresh);
  return fresh;
}

// ---------------------------------------------------------------- Hook

interface Loaded {
  status: RulesStatus;
  release: RulesRelease | null;
  index: RulesIndex | null;
  lookup: RulesLookup | null;
  error: string;
  updated: boolean;
}

/** Ein fehlgeschlagenes Textstück frühestens nach so langer Zeit noch einmal holen. */
const RETRY_MS = 20_000;

const EMPTY: Loaded = { status: 'unknown', release: null, index: null, lookup: null, error: '', updated: false };

/**
 * Das Regelwerk eines Tisches. `release` aus dem Abgleich: undefined = noch keine Antwort (dann gilt das Gemerkte),
 * null = nicht freigegeben.
 */
export function useRules(invite: PlayerInvite, release: RulesRelease | null | undefined): RulesView {
  const [loaded, setLoaded] = useState<Loaded>(EMPTY);
  const [, setVersion] = useState(0);
  const chunks = useRef(new Map<string, RulesChunk | null>());
  const pending = useRef(new Set<string>());
  /** Fehlgeschlagene Stücke: wann zuletzt versucht (ohne Netz nicht bei jedem Zeichnen neu). */
  const failed = useRef(new Map<string, number>());
  const shown = useRef<string | null>(null);
  const { table } = invite;
  // Neuer Anlauf: `attempt` startet das Laden neu; `due` heißt, es fehlt noch etwas.
  const [attempt, setAttempt] = useState(0);
  const due = useRef(false);
  const tries = useRef(0);
  const timer = useRef(0);
  const again = useCallback(() => {
    window.clearTimeout(timer.current);
    if (!due.current) return;
    due.current = false;
    setAttempt((n) => n + 1);
  }, []);
  /** Etwas kam nicht an: später noch einmal, mit wachsender Pause – im Hintergrund erst beim Zurückkommen. */
  const missed = useCallback(() => {
    due.current = true;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (document.visibilityState === 'visible') again();
    }, rulesRetryDelay(tries.current++));
  }, [again]);
  const releaseKey = release === undefined ? 'unknown' : release === null ? 'none' : `${release.index}/${release.blobs.join(',')}`;

  useEffect(() => {
    let stopped = false;
    void (async () => {
      let rel = release;
      if (rel === undefined) {
        rel = await storedRelease(table);
        if (stopped) return;
        if (rel === undefined) {
          setLoaded((l) => (l.status === 'ready' ? l : EMPTY));
          return;
        }
      } else await rememberRelease(table, rel);
      if (stopped) return;
      if (rel === null) {
        due.current = false;
        // Zurückgezogen: kein Charakterbau mehr, aber was das Gerät schon hat, bleibt zum Nachlesen und für den Bogen.
        const old = await lastGood(table);
        if (stopped) return;
        setLoaded({ ...EMPTY, status: 'none', index: old?.index ?? null, lookup: old ? rulesLookup(old.index.pages) : null });
        return;
      }
      const r = rel;
      setLoaded((l) => (l.release?.index === r.index && l.status === 'ready' ? l : { ...l, status: l.status === 'ready' || l.status === 'error' ? l.status : 'loading' }));
      try {
        const index = reviveRulesIndex(await blob(invite, r.index));
        if (stopped) return;
        if (!index) throw new LoadError('Das Regelwerk stammt aus einer anderen Fassung von Weltwerk und lässt sich hier nicht lesen.');
        const updated = shown.current !== null && shown.current !== r.index;
        shown.current = r.index;
        setLoaded({ status: 'ready', release: r, index, lookup: rulesLookup(index.pages), error: '', updated });
        await rememberRelease(goodKey(table), r);
        // Für ohne Netz: alle Textstücke gleich mitholen (klein, meist zwei bis drei).
        for (const c of index.chunks) {
          if (stopped) return;
          try {
            await blob(invite, c.hash);
          } catch {
            if (!stopped) missed();
            return;
          }
        }
        due.current = false;
        tries.current = 0;
        void cleanup();
      } catch (e) {
        if (stopped) return;
        const error = e instanceof Error ? e.message : 'Das Regelwerk ließ sich nicht laden.';
        // Die neue Freigabe kam nicht an: mit der zuletzt geladenen weiter (ohne Netz, schwaches Netz am Tisch).
        const old = await lastGood(table);
        if (stopped) return;
        missed();
        setLoaded((l) => {
          if (l.status === 'ready') return l;
          if (old) return { status: 'ready', release: old.release, index: old.index, lookup: rulesLookup(old.index.pages), error, updated: false };
          return { ...EMPTY, status: 'error', release: r, error };
        });
      }
    })();
    return () => {
      stopped = true;
    };
    // `release` steckt vollständig in releaseKey.
  }, [releaseKey, table, invite, attempt, missed]);

  // Neue Freigabe-Nachricht (kommt mit jedem Wiederverbinden), Netz wieder da, App wieder vorn: gleich weiter.
  useEffect(() => {
    if (release !== undefined) again();
  }, [release, again]);
  useEffect(() => {
    const wake = () => {
      if (document.visibilityState === 'visible') again();
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => {
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      window.clearTimeout(timer.current);
    };
  }, [again]);

  const retry = useCallback(() => {
    tries.current = 0;
    setLoaded((l) => (l.status === 'error' ? { ...l, status: 'loading' } : l));
    due.current = true;
    again();
  }, [again]);

  const index = loaded.index;
  const text = useCallback(
    (pageId: string): RulesText | null | undefined => {
      if (!index) return null;
      const hash = chunkHashOf(index, pageId);
      if (!hash) return null;
      const c = chunks.current.get(hash);
      if (c !== undefined) return c?.texts[pageId] ?? null;
      const last = failed.current.get(hash);
      if (last !== undefined && Date.now() - last < RETRY_MS) return null;
      if (!pending.current.has(hash)) {
        pending.current.add(hash);
        void blob(invite, hash)
          .then((raw) => {
            chunks.current.set(hash, reviveRulesChunk(raw));
            failed.current.delete(hash);
          })
          .catch(() => failed.current.set(hash, Date.now()))
          .finally(() => {
            pending.current.delete(hash);
            setVersion((v) => v + 1);
          });
      }
      return undefined;
    },
    [index, invite],
  );

  return { ...loaded, retry, text };
}

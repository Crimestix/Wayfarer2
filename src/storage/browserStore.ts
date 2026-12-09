import type { Page } from '../domain/types';
import { imageFileName, revivePage, type CampaignStore } from './store';

/**
 * Ablage im Browser (nur für die Vorschau ohne Tauri): Seiten und Bilder in IndexedDB.
 * Fällt auf reinen Arbeitsspeicher zurück, wenn IndexedDB fehlt (z. B. in Tests).
 */
const DB_NAME = 'wayfarer2-vorschau';

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('pages')) db.createObjectStore('pages');
      if (!db.objectStoreNames.contains('images')) db.createObjectStore('images');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

function run<T>(db: IDBDatabase, store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error ?? new Error('Speichern im Browser fehlgeschlagen'));
  });
}

export class BrowserStore implements CampaignStore {
  readonly name = 'Vorschau-Kampagne';
  readonly location = 'Browser-Speicher (nur Vorschau)';
  private pages = new Map<string, Page>();
  private imageUrls = new Map<string, string>();

  private constructor(private db: IDBDatabase | null) {}

  static async open(): Promise<BrowserStore> {
    const store = new BrowserStore(await openDb());
    if (store.db) {
      const blobs = await run<unknown[]>(store.db, 'images', 'readonly', (s) => s.getAll());
      const keys = await run<IDBValidKey[]>(store.db, 'images', 'readonly', (s) => s.getAllKeys());
      (keys ?? []).forEach((k, i) => {
        const blob = blobs?.[i];
        if (blob instanceof Blob) store.imageUrls.set(String(k), URL.createObjectURL(blob));
      });
    }
    return store;
  }

  async loadPages(): Promise<Page[]> {
    if (this.db) {
      const raw = await run<unknown[]>(this.db, 'pages', 'readonly', (s) => s.getAll());
      for (const r of raw ?? []) {
        const p = revivePage(r);
        if (p) this.pages.set(p.id, p);
      }
    }
    return [...this.pages.values()];
  }

  async putPages(pages: Page[]): Promise<void> {
    for (const p of pages) this.pages.set(p.id, p);
    const db = this.db;
    if (db) await run(db, 'pages', 'readwrite', (s) => void pages.forEach((p) => s.put(p, p.id)));
  }

  async deletePages(ids: string[]): Promise<void> {
    for (const id of ids) this.pages.delete(id);
    const db = this.db;
    if (db) await run(db, 'pages', 'readwrite', (s) => void ids.forEach((id) => s.delete(id)));
  }

  // Die Vorschau hält solche Daten im Browser-Speicher.
  async loadSetting(key: string): Promise<string | null> {
    return localStorage.getItem(`wf2:preview:${key}`);
  }

  async saveSetting(key: string, value: string): Promise<void> {
    localStorage.setItem(`wf2:preview:${key}`, value);
  }

  async saveImage(data: Uint8Array, ext: string): Promise<string> {
    const file = imageFileName(ext);
    const type = ext === 'svg' ? 'image/svg+xml' : `image/${ext === 'jpg' ? 'jpeg' : ext}`;
    const blob = new Blob([data as Uint8Array<ArrayBuffer>], { type });
    const db = this.db;
    if (db) await run(db, 'images', 'readwrite', (s) => s.put(blob, file));
    this.imageUrls.set(file, URL.createObjectURL(blob));
    return file;
  }

  imageUrl(file: string): string {
    return this.imageUrls.get(file) ?? '';
  }

  async close(): Promise<void> {
    this.db?.close();
  }
}

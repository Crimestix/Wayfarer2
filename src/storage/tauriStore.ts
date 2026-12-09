import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import type { Page } from '../domain/types';
import { imageFileName, revivePage, type CampaignStore } from './store';

interface CampaignInfo {
  dir: string;
  name: string;
}

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** Ablage über die Rust-Seite: eine SQLite-Datei je Kampagne, Bilder im Unterordner „bilder“. */
export class TauriStore implements CampaignStore {
  private constructor(private info: CampaignInfo) {}

  get name(): string {
    return this.info.name;
  }

  get location(): string {
    return this.info.dir;
  }

  static async open(dir: string): Promise<TauriStore> {
    return new TauriStore(await invoke<CampaignInfo>('campaign_open', { dir }));
  }

  static async create(dir: string, name: string): Promise<TauriStore> {
    return new TauriStore(await invoke<CampaignInfo>('campaign_create', { dir, name }));
  }

  async loadPages(): Promise<Page[]> {
    const rows = await invoke<string[]>('pages_load');
    const out: Page[] = [];
    for (const row of rows) {
      try {
        const p = revivePage(JSON.parse(row));
        if (p) out.push(p);
      } catch {
        // Eine beschädigte Zeile darf das Öffnen nicht verhindern.
      }
    }
    return out;
  }

  async putPages(pages: Page[]): Promise<void> {
    await invoke('pages_put', { rows: pages.map((p) => ({ id: p.id, data: JSON.stringify(p) })) });
  }

  async deletePages(ids: string[]): Promise<void> {
    await invoke('pages_delete', { ids });
  }

  async loadSetting(key: string): Promise<string | null> {
    return invoke<string | null>('setting_load', { key });
  }

  async saveSetting(key: string, value: string): Promise<void> {
    await invoke('setting_save', { key, value });
  }

  async saveImage(data: Uint8Array, ext: string): Promise<string> {
    const file = imageFileName(ext);
    await invoke('image_save', data, { headers: { 'x-file': file } });
    return file;
  }

  async downloadImage(url: string): Promise<string> {
    return invoke<string>('image_download', { url, stem: crypto.randomUUID() });
  }

  imageUrl(file: string): string {
    return convertFileSrc(file, 'wfimg');
  }

  async close(): Promise<void> {
    await invoke('campaign_close');
  }
}

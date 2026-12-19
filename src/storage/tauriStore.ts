import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import type { Page } from '../domain/types';
import { PROJECT_EXTENSION, TEXT_EXTENSION } from './projectFile';
import { imageFileName, revivePage, type CampaignStore } from './store';

interface CampaignInfo {
  dir: string;
  name: string;
}

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

const PROJECT_FILTER = [{ name: 'Weltwerk-Projekt', extensions: [PROJECT_EXTENSION] }];

/** Fragt, wohin das Projekt exportiert werden soll, und schreibt die Datei. Gibt den Pfad zurück oder null bei Abbruch. */
export async function exportProject(suggestedName: string): Promise<string | null> {
  const { save } = await import('@tauri-apps/plugin-dialog');
  const file = await save({ title: 'Projekt exportieren', defaultPath: suggestedName, filters: PROJECT_FILTER });
  if (!file) return null;
  return invoke<string>('project_export', { file });
}

/** Fragt, wohin der Text soll, und schreibt ihn. Gibt den Pfad zurück oder null bei Abbruch. */
export async function exportText(suggestedName: string, text: () => string): Promise<string | null> {
  const { save } = await import('@tauri-apps/plugin-dialog');
  const file = await save({ title: 'Als Text exportieren', defaultPath: suggestedName, filters: [{ name: 'Text (Markdown)', extensions: [TEXT_EXTENSION] }] });
  if (!file) return null;
  return invoke<string>('text_export', { file, text: text() });
}

/** Fragt nach einer .weltwerk-Datei. */
export async function pickProjectFile(): Promise<string | null> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const res = await open({ title: 'Projektdatei wählen', multiple: false, directory: false, filters: PROJECT_FILTER });
  return typeof res === 'string' ? res : null;
}

/** Entpackt eine Projektdatei in einen neuen oder leeren Ordner (sonst in einen Unterordner). Gibt den Projektordner zurück. */
export async function importProject(file: string, dir: string): Promise<string> {
  return invoke<string>('project_import', { file, dir });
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

import { reviveMap } from '../domain/map';
import type { Page } from '../domain/types';

/** Ablage einer geöffneten Kampagne. */
export interface CampaignStore {
  readonly name: string;
  /** Wo die Kampagne liegt (Ordnerpfad oder „Browser“). */
  readonly location: string;
  loadPages(): Promise<Page[]>;
  putPages(pages: Page[]): Promise<void>;
  deletePages(ids: string[]): Promise<void>;
  /** Speichert ein Bild und gibt den Dateinamen zurück. */
  saveImage(data: Uint8Array, ext: string): Promise<string>;
  /** Adresse, unter der ein gespeichertes Bild angezeigt werden kann. */
  imageUrl(file: string): string;
  /** Weitere Daten der Kampagne (z. B. Kalender) als Text; null, wenn noch nichts gespeichert ist. */
  loadSetting(key: string): Promise<string | null>;
  saveSetting(key: string, value: string): Promise<void>;
  /** Lädt ein Bild aus dem Netz in die Kampagne (nur in der App). Gibt den Dateinamen zurück. */
  downloadImage?(url: string): Promise<string>;
  close(): Promise<void>;
}

export interface RecentCampaign {
  dir: string;
  name: string;
  openedAt: number;
}

export function imageFileName(ext: string, id: string = crypto.randomUUID()): string {
  const clean = ext.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'png';
  return `${id}.${clean === 'jpeg' ? 'jpg' : clean}`;
}

export function extensionOf(file: { name: string; type: string }): string {
  const fromName = /\.([a-z0-9]+)$/i.exec(file.name)?.[1];
  if (fromName) return fromName;
  return file.type.split('/')[1] ?? 'png';
}

/** Seite aus gespeichertem JSON lesen; fehlende Felder bekommen Vorgaben, damit alte Daten nie scheitern. */
export function revivePage(raw: unknown): Page | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Partial<Page>;
  if (typeof r.id !== 'string') return null;
  const now = Date.now();
  return {
    id: r.id,
    parentId: typeof r.parentId === 'string' ? r.parentId : null,
    order: typeof r.order === 'number' ? r.order : 0,
    title: typeof r.title === 'string' ? r.title : '',
    icon: typeof r.icon === 'string' ? r.icon : 'file',
    isTemplate: r.isTemplate === true,
    hidden: r.hidden === true,
    deletedAt: typeof r.deletedAt === 'number' ? r.deletedAt : null,
    deletedRoot: r.deletedRoot === true,
    content: r.content && typeof r.content === 'object' ? r.content : { type: 'doc', content: [{ type: 'paragraph' }] },
    tabs: Array.isArray(r.tabs)
      ? r.tabs.filter((t) => t && typeof t.id === 'string' && t.content && typeof t.content === 'object')
        .map((t) => ({
          id: t.id,
          name: typeof t.name === 'string' ? t.name : 'Reiter',
          content: t.content,
          ...(t.map !== undefined ? { map: reviveMap(t.map) } : {}),
        }))
      : [],
    kindId: typeof r.kindId === 'string' ? r.kindId : null,
    banner: r.banner && typeof r.banner.file === 'string' ? { file: r.banner.file, offsetY: Number(r.banner.offsetY) || 50 } : null,
    blocks: Array.isArray(r.blocks) ? r.blocks : [],
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : now,
    updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : now,
  };
}

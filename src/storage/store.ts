import { isShelfArea } from '../domain/areas';
import { reviveMap } from '../domain/map';
import { reviveTimeline } from '../domain/timelineTab';
import { cleanAliases } from '../domain/pages';
import { revivePinRef, revivePresence, reviveWindow } from '../domain/presence';
import type { Page, PageOrigin, Placement } from '../domain/types';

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

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Arten lesen. Frühere Fassungen kannten genau eine Seitenart (`kindId`) – sie wird zur ersten Art. */
function reviveKindIds(r: Record<string, unknown>): string[] {
  const ids = strings(r['kindIds']).filter((id) => id !== '');
  const legacy = r['kindId'];
  if (typeof legacy === 'string' && legacy !== '') ids.unshift(legacy);
  return [...new Set(ids)];
}

function revivePlacements(raw: unknown): Placement[] {
  if (!Array.isArray(raw)) return [];
  const out: Placement[] = [];
  const seen = new Set<string>();
  for (const x of raw as unknown[]) {
    if (typeof x !== 'object' || x === null) continue;
    const p = x as Partial<Placement>;
    if (typeof p.id !== 'string' || typeof p.parentId !== 'string' || seen.has(p.id)) continue;
    seen.add(p.id);
    out.push({
      id: p.id,
      parentId: p.parentId,
      order: typeof p.order === 'number' && Number.isFinite(p.order) ? p.order : out.length,
      label: typeof p.label === 'string' ? p.label : '',
      tabId: typeof p.tabId === 'string' ? p.tabId : null,
    });
  }
  return out;
}

/** Herkunft einer übernommenen Seite – nur vollständig, sonst keine. */
function reviveOrigin(raw: unknown): PageOrigin | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (r['source'] !== 'srd-5.2.1' || typeof r['id'] !== 'string' || r['id'] === '' || typeof r['hash'] !== 'string') return null;
  const had = Array.isArray(r['had']) ? r['had'].filter((x): x is string => typeof x === 'string') : [];
  return { source: r['source'], id: r['id'], hash: r['hash'], ...(had.length ? { had } : {}) };
}

const withOrigin = (origin: PageOrigin | null): { origin?: PageOrigin } => (origin ? { origin } : {});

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
    story: r.story === true && r.isTemplate !== true,
    area: isShelfArea(r.area) && r.isTemplate !== true && r.story !== true ? r.area : null,
    playState: r.playState === 'played' || r.playState === 'skipped' || r.playState === 'other' ? r.playState : null,
    branching: r.branching === true,
    storyKind: r.storyKind === 'act' || r.storyKind === 'chapter' || r.storyKind === 'scene' ? r.storyKind : null,
    summary: typeof r.summary === 'string' ? r.summary : '',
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
          ...(t.timeline !== undefined ? { timeline: reviveTimeline(t.timeline) } : {}),
        }))
      : [],
    kindIds: reviveKindIds(raw as Record<string, unknown>),
    aliases: cleanAliases(strings(r.aliases)),
    placements: revivePlacements(r.placements),
    banner: r.banner && typeof r.banner.file === 'string' ? { file: r.banner.file, offsetY: Number(r.banner.offsetY) || 50 } : null,
    blocks: Array.isArray(r.blocks) ? r.blocks : [],
    presence: revivePresence(r.presence),
    ...(typeof r.waitsAt === 'string' && r.waitsAt !== '' ? { stage: null, waitsAt: r.waitsAt } : { stage: revivePinRef(r.stage) }),
    window: reviveWindow(r.window),
    ...withOrigin(reviveOrigin(r.origin)),
    ...(r.playerHidden === true ? { playerHidden: true as const } : {}),
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : now,
    updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : now,
  };
}

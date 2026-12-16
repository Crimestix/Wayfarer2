/**
 * „Den Spielern zeigen“: welche Bilder eine Seite anbietet, und die gespeicherte Verbindung zum Tisch der Spieler.
 *
 * Gezeigt wird nur, was der Spielleiter ausdrücklich wählt: Titel und ein Bild. Bilder in Geheimnissen werden nie
 * angeboten, Seitentext geht nie hinaus.
 */
import type { DocNode, Page } from './types';

export interface ShareImage {
  file: string;
  /** Woher das Bild stammt – für die Auswahl („Bild der Seitenleiste“, „Banner“, „Bild im Text“). */
  source: 'side' | 'banner' | 'text';
  caption: string;
}

/** Bilder im Text, ohne die in Geheimnissen. */
function textImages(node: DocNode | undefined, out: ShareImage[]): void {
  if (!node || node.type === 'secret') return;
  if (node.type === 'image') {
    const file = node.attrs?.['file'];
    if (typeof file === 'string' && file !== '') {
      const alt = node.attrs?.['alt'];
      out.push({ file, source: 'text', caption: typeof alt === 'string' ? alt : '' });
    }
  }
  for (const c of node.content ?? []) textImages(c, out);
}

/**
 * Bilder, die eine Seite zum Zeigen anbietet: zuerst die der Seitenleiste (meist das Porträt), dann das Banner, dann
 * die im Text (Hauptseite und Textreiter). Jedes Bild nur einmal.
 */
export function shareImages(page: Pick<Page, 'blocks' | 'banner' | 'content' | 'tabs'>): ShareImage[] {
  const all: ShareImage[] = [];
  for (const b of page.blocks) if (b.kind === 'image' && b.file) all.push({ file: b.file, source: 'side', caption: b.caption });
  if (page.banner) all.push({ file: page.banner.file, source: 'banner', caption: '' });
  textImages(page.content, all);
  for (const t of page.tabs) if (!t.map && !t.timeline) textImages(t.content, all);
  const seen = new Set<string>();
  return all.filter((i) => (seen.has(i.file) ? false : (seen.add(i.file), true)));
}

const SOURCE_LABEL: Record<ShareImage['source'], string> = { side: 'Bild der Seitenleiste', banner: 'Banner', text: 'Bild im Text' };

/**
 * Beschriftung jedes Bildes in der Auswahl: die Bildunterschrift, sonst die Herkunft – bei mehreren gleicher Herkunft
 * mit eigener Nummer je Herkunft („Bild im Text 2“).
 */
export function shareImageLabels(images: ShareImage[]): string[] {
  const total = new Map<ShareImage['source'], number>();
  for (const i of images) total.set(i.source, (total.get(i.source) ?? 0) + 1);
  const seen = new Map<ShareImage['source'], number>();
  return images.map((i) => {
    const n = (seen.get(i.source) ?? 0) + 1;
    seen.set(i.source, n);
    const caption = i.caption.trim();
    if (caption) return caption;
    return (total.get(i.source) ?? 0) > 1 ? `${SOURCE_LABEL[i.source]} ${n}` : SOURCE_LABEL[i.source];
  });
}

/** Verbindung einer Kampagne zu ihrem Tisch beim Dienst. Liegt nur in der Kampagnendatei, nie im Repository. */
export interface PlayerLinkConfig {
  /** Adresse des Dienstes, ohne „/“ am Ende. */
  url: string;
  table: string;
  /** Schlüssel des Spielleiters. */
  key: string;
  /** Beitrittscode für den Einladungslink. */
  code: string;
}

/** Was Weltwerk zuletzt gezeigt hat: Seite und Kennung des Zeigens (für „Wird gezeigt“, auch nach einem Neustart). */
export interface ShownFor {
  page: string;
  id: string;
}

export function reviveShownFor(raw: unknown): ShownFor | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  return typeof r['page'] === 'string' && typeof r['id'] === 'string' ? { page: r['page'], id: r['id'] } : null;
}

/** Rechner, auf denen der Dienst zum Ausprobieren läuft – nur dort ist eine unverschlüsselte Adresse erlaubt. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Adresse des Dienstes aufräumen. Nur https (sonst ginge der Schlüssel offen durchs Netz), außer auf diesem Rechner. */
export function normalizeServiceUrl(raw: string): string | null {
  const t = raw.trim().replace(/\/+$/, '');
  try {
    const u = new URL(t);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && LOCAL_HOSTS.has(u.hostname))) return null;
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

export function revivePlayerLink(raw: unknown): PlayerLinkConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const url = typeof r['url'] === 'string' ? normalizeServiceUrl(r['url']) : null;
  const str = (k: string): string | null => (typeof r[k] === 'string' && r[k] !== '' ? (r[k] as string) : null);
  const table = str('table');
  const key = str('key');
  const code = str('code');
  return url && table && key && code ? { url, table, key, code } : null;
}

/** Einladungslink für die Spieler. Der Code steht hinter „#“ und geht so nie in Aufzeichnungen des Dienstes. */
export function inviteLink(cfg: PlayerLinkConfig): string {
  return `${cfg.url}/t/${cfg.table}#${cfg.code}`;
}

/**
 * Persönlicher Link eines Spielers: `/t/<tisch>#p.<spieler>.<schlüssel>`. Damit kommt er auf einem neuen Gerät (oder
 * nach gelöschtem Symbol) wieder zu seinem Bogen – der einzige Weg zurück, ihn verschickt der Spielleiter.
 */
export function personalLink(cfg: Pick<PlayerLinkConfig, 'url' | 'table'>, player: string, key: string): string {
  return `${cfg.url}/t/${cfg.table}#p.${player}.${key}`;
}

/** Größte Kante eines gezeigten Bildes (Pixel). Reicht für Tablets und hält die Übertragung kurz. */
export const SHARE_MAX_EDGE = 1600;

/** Zielgröße beim Verkleinern: Seitenverhältnis bleibt, nie vergrößern. */
export function fitWithin(width: number, height: number, max = SHARE_MAX_EDGE): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const s = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * s)), height: Math.max(1, Math.round(height * s)) };
}

import { makeId } from '../domain/pages';
import type { CampaignStore } from '../storage/store';
import type { Page } from '../domain/types';
import { applyMapFiles, applyImageFiles, collectImageUrls, collectMapUrls, convertLkExport, isLkAsset, parseLkExport, readLkFile, repairLkTabs, addLkMaps, type ImportResult, type MapCatchUp, type TabRepair } from './legendkeeper';

/** Liest und wandelt die Datei um – noch bevor irgendetwas angelegt wird. */
export async function prepareLkImport(data: Uint8Array<ArrayBuffer>): Promise<ImportResult> {
  const result = convertLkExport(parseLkExport(await readLkFile(data)), { now: Date.now(), makeId });
  if (result.pages.length === 0) throw new Error('In der Sicherung stehen keine Seiten.');
  return result;
}

export interface ImportOutcome {
  pages: number;
  images: number;
  failedImages: number;
  skippedTabs: ImportResult['report']['skippedTabs'];
}

const PARALLEL = 6;
const CHUNK = 100;

/** Lädt die Bilder herunter und schreibt alle Seiten in die (neue, leere) Kampagne. */
export async function runLkImport(
  store: CampaignStore,
  prepared: ImportResult,
  onProgress: (done: number, total: number) => void,
): Promise<ImportOutcome> {
  const urls = store.downloadImage ? collectImageUrls(prepared.pages).filter(isLkAsset) : [];
  const files = new Map<string, string>();
  let done = 0;
  let failed = 0;
  onProgress(0, urls.length);
  const queue = [...urls];
  const worker = async () => {
    for (let url = queue.shift(); url !== undefined; url = queue.shift()) {
      try {
        files.set(url, await store.downloadImage!(url));
      } catch {
        failed++;
      }
      onProgress(++done, urls.length);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));

  const pages = applyImageFiles(prepared.pages, files);
  for (let i = 0; i < pages.length; i += CHUNK) await store.putPages(pages.slice(i, i + CHUNK));
  return { pages: pages.length, images: files.size, failedImages: failed, skippedTabs: prepared.report.skippedTabs };
}

/** Reiter nachholen: welche Seiten sich mit dieser Sicherung aufteilen lassen (noch ohne zu speichern). */
export async function prepareTabRepair(data: Uint8Array<ArrayBuffer>, pages: Page[]): Promise<TabRepair> {
  return repairLkTabs(pages, parseLkExport(await readLkFile(data)), { now: Date.now(), makeId });
}

/** Karten nachholen: welche Kartenreiter die Sicherung für schon übernommene Seiten bringt (noch ohne zu speichern). */
export async function prepareMapCatchUp(data: Uint8Array<ArrayBuffer>, pages: Page[]): Promise<MapCatchUp> {
  return addLkMaps(pages, parseLkExport(await readLkFile(data)), { now: Date.now(), makeId });
}

/** Lädt die Kartenbilder herunter und gibt die fertigen Seiten zurück. Ohne Herunterladen (Vorschau) bleiben die Netzadressen. */
export async function loadMapImages(
  store: CampaignStore,
  pages: Page[],
  onProgress: (done: number, total: number) => void,
): Promise<{ pages: Page[]; failed: number }> {
  const download = store.downloadImage?.bind(store);
  if (!download) return { pages, failed: 0 };
  const urls = collectMapUrls(pages).filter(isLkAsset);
  const files = new Map<string, string>();
  let done = 0;
  let failed = 0;
  onProgress(0, urls.length);
  const queue = [...urls];
  const worker = async () => {
    for (let url = queue.shift(); url !== undefined; url = queue.shift()) {
      try {
        files.set(url, await download(url));
      } catch {
        failed++;
      }
      onProgress(++done, urls.length);
    }
  };
  await Promise.all(Array.from({ length: 3 }, worker));
  return { pages: applyMapFiles(pages, files), failed };
}

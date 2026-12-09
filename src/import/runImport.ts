import { makeId } from '../domain/pages';
import type { CampaignStore } from '../storage/store';
import type { Page } from '../domain/types';
import { applyImageFiles, collectImageUrls, convertLkExport, isLkAsset, parseLkExport, readLkFile, repairLkTabs, type ImportResult, type TabRepair } from './legendkeeper';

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

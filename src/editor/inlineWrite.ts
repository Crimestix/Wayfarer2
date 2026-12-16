/**
 * Einen Block im Text einer Seite lesen und ändern – unabhängig davon, ob (und welcher) Editor gerade offen ist. So
 * wirkt etwa ein „Rückgängig“ auch dann auf den jetzigen Stand, wenn der Editor inzwischen geschlossen wurde.
 */
import { inlineBlock, replaceInlineBlockInPage, type BlockData } from '../domain/blocks';
import type { Workspace } from '../storage/workspace';
import { flushEditors, reloadEditors, writeBlockInEditors, type ExternalWrite } from './flush';

/** Der jetzige Stand eines Blocks (offene Editoren werden vorher übernommen). */
export function readInlineBlock(ws: Workspace, pageId: string, blockId: string): BlockData | undefined {
  flushEditors();
  const page = ws.get(pageId);
  return page ? inlineBlock(page, blockId) : undefined;
}

/**
 * Einen Block im Text einer Seite ändern – im offenen Editor an Ort und Stelle, sonst direkt in der Seite (sofort
 * gespeichert). false, wenn der Block nicht (eindeutig) im Text steht.
 */
export function writeInlineBlock(ws: Workspace, pageId: string, blockId: string, data: BlockData, opts: ExternalWrite = {}): boolean {
  if (writeBlockInEditors(pageId, blockId, data, opts)) {
    flushEditors();
    return true;
  }
  flushEditors();
  const page = ws.get(pageId);
  const next = page ? replaceInlineBlockInPage(page, blockId, data) : null;
  if (!next) return false;
  ws.update(pageId, () => next, { immediate: true });
  reloadEditors(pageId, opts);
  return true;
}

/** Einen Block auf seinem jetzigen Stand ändern; false, wenn er nicht (mehr) da ist oder `change` null gibt. */
export function changeInlineBlock(ws: Workspace, pageId: string, blockId: string, change: (b: BlockData) => BlockData | null): boolean {
  const cur = readInlineBlock(ws, pageId, blockId);
  const next = cur ? change(cur) : null;
  return next ? writeInlineBlock(ws, pageId, blockId, next) : false;
}

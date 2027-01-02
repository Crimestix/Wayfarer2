/**
 * Zeitleisten-Import ausführen und zurücknehmen: erst die Bilder, dann die Sicherung als Einstellung der Kampagne, dann
 * alle Seiten in einem Schwung (`Workspace.commit`). Die Oberfläche ruft vorher `flushEditors()`, damit nichts
 * Geschriebenes fehlt.
 */
import type { TimelineFile } from '../domain/timelineFile';
import { planTimelineImport, type ImportDecisions, type ImportEnv, type ImportWorld, type NeededImage, type TimelineImportPlan } from '../domain/timelineImport';
import { makeTimelineBackup, planTimelineUndo, reviveTimelineBackup, TIMELINE_BACKUP_SETTING, type TimelineBackup, type TimelineUndo } from '../domain/timelineUndo';
import { imageHash } from '../domain/timelineZip';
import type { CampaignStore } from './store';
import type { Workspace } from './workspace';

/** Woher die Bilder des Imports kommen (das geöffnete ZIP). */
export interface ImageSource {
  load: (path: string) => Promise<Uint8Array | null>;
  onSaved?: (done: number, total: number) => void;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// ── Vorhandene Bilder wiedererkennen ──

/** Prüfsummen gespeicherter Bilder; ihr Inhalt ändert sich nie. '' = nicht lesbar. */
const known = new WeakMap<CampaignStore, ReadonlyMap<string, string>>();
const NONE: ReadonlyMap<string, string> = new Map();
export const imageHashes = (ws: Workspace): ReadonlyMap<string, string> => known.get(ws.store) ?? NONE;

/** Liest die Prüfsummen dieser Bilder nach, eins nach dem anderen. */
export async function learnImages(ws: Workspace, files: readonly string[]): Promise<void> {
  for (const file of files) {
    if (imageHashes(ws).has(file)) continue;
    let hash = '';
    try {
      const url = ws.store.imageUrl(file);
      const res = url === '' || /^https?:/i.test(file) ? null : await fetch(url);
      if (res?.ok) hash = imageHash(new Uint8Array(await res.arrayBuffer()));
    } catch {
      // Nicht lesbar: Dann gilt es als anderes Bild, und der Spielleiter entscheidet.
    }
    known.set(ws.store, new Map([...imageHashes(ws), [file, hash]]));
  }
}

/** Welche Bilder aus einem ZIP schon gespeichert wurden (Prüfsumme → Datei) – auch nach Zurücknehmen oder Abbruch. */
const SAVED_SETTING = 'timeline-import.images';

async function loadSaved(ws: Workspace): Promise<Map<string, string>> {
  try {
    const raw = JSON.parse((await ws.store.loadSetting(SAVED_SETTING)) ?? '{}') as unknown;
    return new Map(typeof raw === 'object' && raw !== null ? Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === 'string') : []);
  } catch {
    return new Map();
  }
}

/** Speichert ein Bild und gibt seine Datei zurück; liegt genau dieses schon da, wird es wiederverwendet. */
async function saveImage(ws: Workspace, image: NeededImage, source: ImageSource, saved: Map<string, string>): Promise<string> {
  try {
    const before = saved.get(image.hash);
    if (before !== undefined) {
      await learnImages(ws, [before]);
      if (imageHashes(ws).get(before) === image.hash) return before;
    }
    const bytes = await source.load(image.path);
    if (!bytes) throw new Error('Es fehlt im ZIP.');
    const file = await ws.store.saveImage(bytes, image.kind);
    known.set(ws.store, new Map([...imageHashes(ws), [file, image.hash]]));
    saved.set(image.hash, file);
    // Nur eine Merkhilfe: Gelingt sie nicht, schadet das dem Import nicht.
    await ws.store.saveSetting(SAVED_SETTING, JSON.stringify(Object.fromEntries(saved))).catch(() => undefined);
    return file;
  } catch (e) {
    throw new Error(`Das Bild zu Eintrag ${image.entry.n} „${image.entry.title}“ ließ sich nicht speichern (${message(e)})`);
  }
}

// ── Ausführen ──

/**
 * Plant gegen den Stand von jetzt, speichert die Bilder, sichert und schreibt. Ganz oder gar nicht: Scheitert etwas, wird
 * geworfen und keine Seite ist verändert. Gibt es nichts zu tun, bleibt auch die frühere Sicherung.
 */
export async function runTimelineImport(ws: Workspace, file: TimelineFile, open: ImportWorld['open'], decisions: ImportDecisions, env: ImportEnv, images: ImageSource = { load: async () => null }): Promise<TimelineImportPlan> {
  const files = new Map<string, string>();
  const planNow = () => planTimelineImport(file, { pages: ws.all(), calendar: ws.world.calendar, open: open ?? null, imageHashes: imageHashes(ws) }, decisions, { ...env, imageFile: (hash) => files.get(hash) });
  let plan = planNow();
  const saved = plan.images.length > 0 ? await loadSaved(ws) : new Map<string, string>();
  // Nach jedem Speichern neu geplant: Zwischen Plan und Schreiben liegt so nie ein Warten.
  for (;;) {
    const unknown = plan.unknownImages;
    const needed = plan.images.filter((i) => !files.has(i.hash));
    if (unknown.length === 0 && needed.length === 0) break;
    await learnImages(ws, unknown);
    if (unknown.length === 0) {
      for (const image of needed) {
        files.set(image.hash, await saveImage(ws, image, images, saved));
        images.onSaved?.(files.size, plan.images.length);
      }
    }
    plan = planNow();
  }
  const backup = makeTimelineBackup(plan, env.now);
  if (backup) await ws.commit(plan.pages, { setting: { key: TIMELINE_BACKUP_SETTING, value: JSON.stringify(backup) }, expected: plan.before });
  return plan;
}

/** Die Sicherung des letzten Imports; null, wenn es keine gibt. */
export async function loadTimelineBackup(ws: Workspace): Promise<TimelineBackup | null> {
  try {
    return reviveTimelineBackup(JSON.parse((await ws.store.loadSetting(TIMELINE_BACKUP_SETTING)) ?? 'null') as unknown);
  } catch {
    return null;
  }
}

/** Nimmt den letzten Import zurück; null, wenn es nichts zurückzunehmen gibt. Danach gibt es keine Sicherung mehr. */
export async function undoTimelineImport(ws: Workspace, now: number): Promise<TimelineUndo | null> {
  const backup = await loadTimelineBackup(ws);
  if (!backup) return null;
  const undo = planTimelineUndo(backup, ws.all(), now);
  const expected = undo.pages.flatMap((p) => ws.get(p.id) ?? []);
  await ws.commit(undo.pages, { setting: { key: TIMELINE_BACKUP_SETTING, value: 'null' }, expected });
  return undo;
}

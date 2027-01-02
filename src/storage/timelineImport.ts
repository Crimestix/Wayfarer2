/**
 * Zeitleisten-Import ausführen und zurücknehmen: Sicherung als Einstellung der Kampagne, dann alle Seiten in einem
 * Schwung (`Workspace.commit`). Die Oberfläche ruft vorher `flushEditors()`, damit nichts Geschriebenes fehlt.
 */
import type { TimelineFile } from '../domain/timelineFile';
import { planTimelineImport, type ImportDecisions, type ImportEnv, type ImportWorld, type TimelineImportPlan } from '../domain/timelineImport';
import { makeTimelineBackup, planTimelineUndo, reviveTimelineBackup, TIMELINE_BACKUP_SETTING, type TimelineBackup, type TimelineUndo } from '../domain/timelineUndo';
import type { Workspace } from './workspace';

/**
 * Plant gegen den Stand von jetzt, sichert und schreibt. Ganz oder gar nicht: Scheitert etwas, wird geworfen und nichts
 * ist verändert. Gibt es nichts zu tun, bleibt auch die frühere Sicherung.
 */
export async function runTimelineImport(ws: Workspace, file: TimelineFile, open: ImportWorld['open'], decisions: ImportDecisions, env: ImportEnv): Promise<TimelineImportPlan> {
  const plan = planTimelineImport(file, { pages: ws.all(), calendar: ws.world.calendar, open: open ?? null }, decisions, env);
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

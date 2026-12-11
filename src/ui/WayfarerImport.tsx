/** „Mitschrift aus Wayfarer übernehmen …“: Abende, Zeilen und Notizen aus einer Sicherung von Wayfarer 1. */
import { useMemo, useRef, useState } from 'react';
import { flushEditors } from '../editor/flush';
import type { World } from '../domain/calendar';
import { makeId } from '../domain/pages';
import { ancestors, trash } from '../domain/tree';
import {
  applyImport,
  changedImportedEntries,
  NOTES_PARENT_TITLE,
  parseWayfarerBackup,
  planImport,
  planIsEmpty,
  planPagesUndo,
  planSummary,
  undoImport,
  type ImportPlan,
  type WayfarerBackup,
} from '../domain/wayfarerImport';
import { useApp, useWorkspace, type AppApi } from './context';
import { Dialog } from './Menu';

/** Übernimmt alles auf einmal und meldet es mit „Rückgängig“. Vorhandenes bleibt unverändert. */
function runImport(app: AppApi, backup: WayfarerBackup, takeCalendar: boolean): void {
  flushEditors();
  const ws = app.ws;
  const plan = planImport(backup, { log: ws.log, pages: ws.all(), calendar: ws.world.calendar }, makeId, Date.now());
  const calendar = takeCalendar && plan.calendar === 'none-in-weltwerk' && backup.calendar !== null ? backup.calendar : null;
  if (planIsEmpty(plan) && calendar === null) return;

  if (plan.pages.length > 0) ws.put(plan.pages, { immediate: true });
  if (plan.sessions.length > 0 || plan.entries.length > 0) ws.setLog(applyImport(ws.log, plan));
  const worldBefore: World = ws.world;
  let worldAfter: World | null = null;
  if (calendar !== null) {
    // Ohne Kalender stand „heute“ meist noch am Anfang; dann gilt das Heute aus Wayfarer 1.
    const fresh = worldBefore.now === 0 && backup.now !== null;
    worldAfter = { ...worldBefore, calendar, now: fresh ? (backup.now as number) : worldBefore.now, previousNow: fresh ? null : worldBefore.previousNow };
    ws.setWorld(worldAfter);
  }
  // Die neuen Seiten sichtbar machen: Bereich „Geschichte“ auf, die Elternseite samt allem darüber aufgeklappt.
  const parentId = plan.pages[0]?.parentId ?? plan.pages[0]?.id;
  if (parentId) {
    app.showStory();
    app.expand([parentId, ...ancestors(ws.tree(), parentId).map((p) => p.id)]);
  }

  const summary = planSummary(plan.counts);
  let kept = 0;
  app.notify({
    text: `Übernommen: ${[summary, calendar ? 'Kalender' : ''].filter((s) => s !== '').join(', ')}.`,
    undo: () => {
      flushEditors();
      undoPages(app, plan);
      if (plan.sessions.length > 0 || plan.entries.length > 0) {
        kept = changedImportedEntries(ws.log, plan).length;
        ws.setLog(undoImport(ws.log, plan));
      }
      if (worldAfter !== null && ws.world.calendar === worldAfter.calendar) {
        ws.setWorld({ ...ws.world, calendar: worldBefore.calendar, now: ws.world.now === worldAfter.now ? worldBefore.now : ws.world.now, previousNow: worldBefore.previousNow });
      }
    },
    undone: () =>
      kept === 0
        ? 'Zurückgenommen.'
        : `Zurückgenommen. ${kept === 1 ? 'Eine Zeile, die du seither geändert hast, bleibt' : `${kept} Zeilen, die du seither geändert hast, bleiben`} stehen.`,
  });
}

/**
 * Nimmt die angelegten Seiten zurück: unberührte verschwinden ganz, solche mit eigenen Änderungen gehen in den
 * Papierkorb. Eine Seite, unter der inzwischen eigene Seiten stehen, bleibt (siehe planPagesUndo).
 */
function undoPages(app: AppApi, plan: ImportPlan): void {
  const ws = app.ws;
  const { remove, trashRoots } = planPagesUndo(plan.pages, ws.all());
  if (remove.length > 0) ws.remove(remove);
  const now = Date.now();
  const trashed = trashRoots.flatMap((id) => trash(ws.tree(), id, now));
  if (trashed.length > 0) ws.put(trashed, { immediate: true });
  if (app.currentId !== null && (remove.includes(app.currentId) || trashed.some((p) => p.id === app.currentId))) app.openPage(null);
}

export function WayfarerImportDialog({ onClose }: { onClose: () => void }) {
  const ws = useWorkspace();
  const app = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [backup, setBackup] = useState<WayfarerBackup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [takeCalendar, setTakeCalendar] = useState(true);

  const plan = useMemo(
    () => (backup ? planImport(backup, { log: ws.log, pages: ws.all(), calendar: ws.world.calendar }, () => 'vorschau', 0) : null),
    [backup, ws, ws.log, ws.world.calendar],
  );

  const read = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      let raw: unknown;
      try {
        raw = JSON.parse(await file.text());
      } catch {
        raw = null;
      }
      const result = parseWayfarerBackup(raw);
      if (result.ok) setBackup(result.backup);
      else setError(result.error);
    } finally {
      setBusy(false);
    }
  };

  const offerCalendar = plan !== null && plan.calendar === 'none-in-weltwerk';
  const nothing = plan !== null && planIsEmpty(plan) && !(offerCalendar && takeCalendar);
  const trashed = plan?.counts.trashedPages ?? 0;
  const trashNote =
    trashed > 0 ? (
      <p className="dialog-text muted">
        {trashed === 1
          ? 'Die Seite eines Abends liegt im Papierkorb und kommt nicht neu dazu – dort lässt sie sich wiederherstellen.'
          : `${trashed} Seiten der Abende liegen im Papierkorb und kommen nicht neu dazu – dort lassen sie sich wiederherstellen.`}
      </p>
    ) : null;

  return (
    <Dialog title="Mitschrift aus Wayfarer übernehmen" onClose={onClose} width={520}>
      <>
        {plan && backup ? (
          planIsEmpty(plan) && !offerCalendar ? (
            <>
              <p className="dialog-text">Hier gibt es nichts Neues – alles aus dieser Sicherung steht schon in Weltwerk.</p>
              {trashNote}
            </>
          ) : (
            <div className="w1-plan">
              {!planIsEmpty(plan) && <p className="dialog-text">{planSummary(plan.counts)}.</p>}
              {plan.counts.linked > 0 && (
                <p className="dialog-text">
                  {plan.counts.linked === 1 ? '1 Verweis auf eine Seite erkannt.' : `${plan.counts.linked} Verweise auf Seiten erkannt.`}
                </p>
              )}
              {plan.unmatchedTotal > 0 && (
                <p className="dialog-text">
                  Nicht gefunden: {plan.unmatched.join(', ')}
                  {plan.unmatchedTotal > plan.unmatched.length ? ` und ${plan.unmatchedTotal - plan.unmatched.length} weitere` : ''}. Diese Namen bleiben im Text
                  stehen.
                </p>
              )}
              {plan.counts.skippedEvenings + plan.counts.skippedLines + plan.counts.skippedPages > 0 && (
                <p className="dialog-text muted">Was schon in Weltwerk steht, wird ausgelassen.</p>
              )}
              {trashNote}
              {plan.numberClashes.length > 0 && (
                <p className="dialog-text muted">
                  {plan.numberClashes.length === 1 ? 'Abend' : 'Abende'} {plan.numberClashes.join(', ')} gibt es in Weltwerk schon mit
                  anderem Datum – beide bleiben stehen.
                </p>
              )}
              {plan.calendar === 'different' && (
                <p className="dialog-text danger-text">Die Daten passen nicht zu deinem Kalender. Die Zeilen behalten ihre Weltzeit, stehen in deinem Kalender aber womöglich an anderen Tagen, Wochentagen oder in anderen Jahren.</p>
              )}
              {offerCalendar && (
                <label className="w1-check">
                  <input type="checkbox" checked={takeCalendar} onChange={() => setTakeCalendar(!takeCalendar)} />
                  <span>Kalender aus Wayfarer übernehmen</span>
                </label>
              )}
              {plan.pages.length > 0 && (
                <p className="dialog-text muted">
                  Die Notizen der Abende stehen danach in der Geschichte unter „{NOTES_PARENT_TITLE}“.
                </p>
              )}
            </div>
          )
        ) : (
          <>
            <p className="dialog-text">
              Wähle eine Sicherung aus Wayfarer 1 (wayfarer-sicherung-….json). Die Spielabende und ihre Zeilen kommen in die Chronik, die Notizen der Abende als Seiten in die
              Geschichte. Was schon da ist, bleibt unverändert; nichts kommt doppelt.
            </p>
            {error && <p className="dialog-text danger-text">{error}</p>}
          </>
        )}
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void read(f);
          }}
        />
      </>
      <div className="dialog-actions">
        {plan && backup ? (
          nothing ? (
            <button type="button" className="btn primary" onClick={onClose}>
              Schließen
            </button>
          ) : (
            <>
              <button type="button" className="btn" onClick={onClose}>
                Abbrechen
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  runImport(app, backup, offerCalendar && takeCalendar);
                  onClose();
                }}
              >
                Übernehmen
              </button>
            </>
          )
        ) : (
          <>
            <button type="button" className="btn" onClick={onClose}>
              Abbrechen
            </button>
            <button type="button" className="btn primary" disabled={busy} onClick={() => input.current?.click()}>
              {busy ? 'Liest …' : 'Sicherung (.json) wählen …'}
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}

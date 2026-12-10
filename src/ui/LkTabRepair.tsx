/** Reiter aus LegendKeeper nachholen – für Projekte aus der ersten Fassung der Übernahme. */
import { useRef, useState } from 'react';
import { flushEditors } from '../editor/flush';
import type { TabRepair } from '../import/legendkeeper';
import { prepareTabRepair } from '../import/runImport';
import { useApp, useWorkspace } from './context';
import { Dialog } from './Menu';

export function LkTabRepair({ onClose }: { onClose: () => void }) {
  const ws = useWorkspace();
  const app = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<TabRepair | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const read = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      flushEditors();
      setResult(await prepareTabRepair(new Uint8Array(await file.arrayBuffer()), ws.all()));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const apply = () => {
    if (!result) return;
    // Erst alles Geschriebene sichern und die offene Seite schließen, damit kein Editor alten Text zurückschreibt.
    flushEditors();
    app.openPage(null);
    ws.put(result.pages, { immediate: true });
    setDone(true);
  };

  return (
    <Dialog title="Reiter aus LegendKeeper nachholen" onClose={onClose} width={480}>
      <>
        {done && result ? (
          <p className="dialog-text">
            Fertig: {result.tabs} Reiter auf {result.pages.length} {result.pages.length === 1 ? 'Seite' : 'Seiten'} wiederhergestellt.
          </p>
        ) : result ? (
          result.pages.length === 0 ? (
            <p className="dialog-text">Hier gibt es nichts aufzuteilen – entweder haben die Seiten schon eigene Textreiter oder die Abschnitte sind nicht mehr zu finden.</p>
          ) : (
            <p className="dialog-text">
              {result.pages.length} {result.pages.length === 1 ? 'Seite hat' : 'Seiten haben'} ihre LegendKeeper-Reiter als Abschnitte unten im Text. Daraus werden{' '}
              {result.tabs} Reiter. Was du seitdem in diese Abschnitte geschrieben hast, wandert mit.
            </p>
          )
        ) : (
          <>
            <p className="dialog-text">
              Bei der ersten Übernahme gab es in Weltwerk noch keine Reiter. Deshalb stehen weitere LegendKeeper-Reiter (z. B. „Glaube“, „Ränge“) als Abschnitt mit großer
              Überschrift unten auf der Seite. Wähle dieselbe Sicherung (.lk) noch einmal, dann werden daraus wieder Reiter. Sonst ändert sich nichts.
            </p>
            {error && <p className="dialog-text danger-text">{error}</p>}
          </>
        )}
        <input
          ref={input}
          type="file"
          accept=".lk"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void read(f);
          }}
        />
      </>
      <div className="dialog-actions">
        {done || (result && result.pages.length === 0) ? (
          <button type="button" className="btn primary" onClick={onClose}>
            Schließen
          </button>
        ) : result ? (
          <>
            <button type="button" className="btn" onClick={onClose}>
              Abbrechen
            </button>
            <button type="button" className="btn primary" onClick={apply}>
              Aufteilen
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn" onClick={onClose}>
              Abbrechen
            </button>
            <button type="button" className="btn primary" disabled={busy} onClick={() => input.current?.click()}>
              {busy ? 'Liest …' : 'Sicherung (.lk) wählen …'}
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}

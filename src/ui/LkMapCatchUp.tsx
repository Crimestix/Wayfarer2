/** Karten aus LegendKeeper nachholen – für Projekte, die übernommen wurden, bevor es Karten gab. */
import { useRef, useState } from 'react';
import { flushEditors } from '../editor/flush';
import type { MapCatchUp } from '../import/legendkeeper';
import { loadMapImages, prepareMapCatchUp } from '../import/runImport';
import { useApp, useWorkspace } from './context';
import { Dialog } from './Menu';

/** `auto`: Weltwerk hat beim Öffnen selbst bemerkt, dass die Karten fehlen – dann läuft nach der Dateiwahl alles ohne weitere Frage. */
export function LkMapCatchUp({ onClose, auto = false, onNever }: { onClose: () => void; auto?: boolean; onNever?: () => void }) {
  const ws = useWorkspace();
  const app = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [found, setFound] = useState<MapCatchUp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [done, setDone] = useState<{ failed: number } | null>(null);

  const read = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      flushEditors();
      const prepared = await prepareMapCatchUp(new Uint8Array(await file.arrayBuffer()), ws.all());
      setFound(prepared);
      // Nichts zu holen, aber Karten als geprüft zu vermerken: gleich still erledigen.
      const nothingNew = prepared.maps + prepared.fixed === 0;
      if ((auto && !nothingNew) || (nothingNew && prepared.pages.length > 0)) {
        await apply(prepared);
        return;
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const apply = async (prepared: MapCatchUp | null = found) => {
    const found = prepared;
    if (!found) return;
    setBusy(true);
    setError(null);
    try {
      const loaded = await loadMapImages(ws.store, found.pages, (d, total) => setProgress({ done: d, total }));
      // Erst alles Geschriebene sichern und die offene Seite schließen; dann die Reiter an den aktuellen Stand hängen.
      flushEditors();
      app.openPage(null);
      const fresh = loaded.pages.flatMap((p) => {
        const now = ws.get(p.id);
        if (!now) return [];
        const have = new Set(now.tabs.map((t) => t.id));
        // Berichtigte Karten ersetzen ihren Stand, neue Kartenreiter kommen hinten dran.
        const fixedMaps = new Map(p.tabs.filter((t) => t.map && have.has(t.id)).map((t) => [t.id, t.map]));
        const tabs = now.tabs.map((t) => (t.map && fixedMaps.get(t.id) ? { ...t, map: fixedMaps.get(t.id) } : t));
        return [{ ...now, tabs: [...tabs, ...p.tabs.filter((t) => t.map && !have.has(t.id))], updatedAt: p.updatedAt }];
      });
      ws.put(fresh, { immediate: true });
      setDone({ failed: loaded.failed });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title="Karten aus LegendKeeper nachholen" onClose={busy ? () => undefined : onClose} width={480}>
      <>
        {done && found ? (
          <p className="dialog-text">
            {found.maps + found.fixed === 0 ? 'Alle Karten aus dieser Sicherung sind schon da und liegen richtig.' : 'Fertig.'}{found.maps > 0 && ` ${found.maps} ${found.maps === 1 ? 'Karte' : 'Karten'} mit ${found.pins} Pins übernommen.`}
            {found.fixed > 0 && ` Auf ${found.fixed} ${found.fixed === 1 ? 'Karte liegen' : 'Karten liegen'} Pins und Formen jetzt an der richtigen Stelle.`}
            {done.failed > 0 && ` ${done.failed} Kartenbilder ließen sich nicht laden – diese Karten haben ihre Pins, aber noch kein Bild.`}
          </p>
        ) : found ? (
          found.maps + found.fixed === 0 ? (
            <p className="dialog-text">In dieser Sicherung gibt es keine Karten, die hier noch fehlen.</p>
          ) : (
            <p className="dialog-text">
              {found.maps > 0 &&
                `${found.maps} ${found.maps === 1 ? 'Karte' : 'Karten'} mit zusammen ${found.pins} Pins kommen als Kartenreiter zu ihren Seiten; die Kartenbilder werden einmal heruntergeladen. `}
              {found.fixed > 0 &&
                `Auf ${found.fixed} schon übernommenen ${found.fixed === 1 ? 'Karte' : 'Karten'} rücken Pins und Formen an die richtige Stelle; was du seither selbst verschoben oder gesetzt hast, bleibt. `}
              An deinen Texten ändert sich nichts.
              {progress && ` Bilder: ${progress.done} von ${progress.total} …`}
            </p>
          )
        ) : (
          <p className="dialog-text">
            {auto && 'Dieses Projekt stammt aus LegendKeeper; seine Karten fehlen noch oder liegen noch nicht richtig. '}
            Wähle deine LegendKeeper-Sicherung (.lk) noch einmal. Weltwerk holt daraus die Karten mit Pins, Wegen, Flächen und Maßstab und hängt sie als Kartenreiter an die
            Seiten, zu denen sie gehören.
          </p>
        )}
        {error && <p className="dialog-text danger-text">{error}</p>}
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
        {done || (found && found.maps + found.fixed === 0) ? (
          <button type="button" className="btn primary" onClick={auto && onNever && found && found.maps + found.fixed === 0 ? onNever : onClose}>
            Schließen
          </button>
        ) : found ? (
          <>
            <button type="button" className="btn" disabled={busy} onClick={onClose}>
              Abbrechen
            </button>
            <button type="button" className="btn primary" disabled={busy} onClick={() => void apply(found)}>
              {busy ? 'Lädt …' : 'Karten übernehmen'}
            </button>
          </>
        ) : (
          <>
            {auto && onNever && (
              <button type="button" className="btn" disabled={busy} onClick={onNever}>
                Nicht mehr fragen
              </button>
            )}
            <button type="button" className="btn" disabled={busy} onClick={onClose}>
              {auto ? 'Später' : 'Abbrechen'}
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

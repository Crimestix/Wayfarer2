/** Zeitleisten aus LegendKeeper nachholen – für Projekte, die übernommen wurden, bevor es Zeitleisten gab. */
import { useRef, useState } from 'react';
import { makeId } from '../domain/pages';
import { flushEditors } from '../editor/flush';
import { addLkTimelines, applyTimelineImageFiles, collectTimelineImageUrls, isLkAsset, parseLkExport, readLkFile, type LkExport, type TimelineCatchUp } from '../import/legendkeeper';
import { useApp, useWorkspace } from './context';
import { Dialog } from './Menu';

const count = (n: number, one: string, many: string) => `${n.toLocaleString('de-DE')} ${n === 1 ? one : many}`;

/** `auto`: Weltwerk hat beim Öffnen selbst bemerkt, dass Zeitleisten fehlen könnten. */
export function LkTimelineCatchUp({ onClose, auto = false, onNever }: { onClose: () => void; auto?: boolean; onNever?: () => void }) {
  const ws = useWorkspace();
  const app = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [exp, setExp] = useState<LkExport | null>(null);
  const [found, setFound] = useState<TimelineCatchUp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<TimelineCatchUp | null>(null);

  const read = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      flushEditors();
      const parsed = parseLkExport(await readLkFile(new Uint8Array(await file.arrayBuffer())));
      setExp(parsed);
      setFound(addLkTimelines(ws.all(), parsed, { now: Date.now(), makeId }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!exp) return;
    setBusy(true);
    // Bilder der Ereignisse zuerst herunterladen (ohne etwas zu ändern); was nicht ankommt, verliert nur sein Bild.
    const files = new Map<string, string>();
    const download = ws.store.downloadImage?.bind(ws.store);
    if (download && found) {
      for (const url of collectTimelineImageUrls(found.pages).filter(isLkAsset)) {
        try {
          files.set(url, await download(url));
        } catch {
          // Ohne Bild weiter.
        }
      }
    }
    // Erst alles Geschriebene sichern; dann gegen den Stand von jetzt rechnen, damit nichts Neueres verloren geht.
    flushEditors();
    app.openPage(null);
    const result = addLkTimelines(ws.all(), exp, { now: Date.now(), makeId });
    if (result.pages.length > 0) ws.put(applyTimelineImageFiles(result.pages, files), { immediate: true });
    setBusy(false);
    setDone(result);
  };

  const nothing = found !== null && found.events + found.timelines + found.filled === 0;

  return (
    <Dialog title="Zeitleisten aus LegendKeeper nachholen" onClose={busy ? () => undefined : onClose} width={480}>
      <>
        {done ? (
          <p className="dialog-text">
            Fertig.{done.timelines > 0 && ` ${count(done.timelines, 'Zeitleiste', 'Zeitleisten')} angelegt.`}
            {done.events > 0 && ` ${count(done.events, 'Ereignis', 'Ereignisse')} übernommen.`}
            {done.filled > 0 && ` ${count(done.filled, 'Ereignis bekam', 'Ereignisse bekamen')} Symbol, Genauigkeit, Deckkraft oder Bild aus LegendKeeper.`}
          </p>
        ) : found ? (
          nothing ? (
            <p className="dialog-text">In dieser Sicherung gibt es keine Zeitleisten oder Ereignisse, die hier noch fehlen.</p>
          ) : (
            <p className="dialog-text">
              {found.timelines > 0 && `${count(found.timelines, 'Zeitleiste kommt', 'Zeitleisten kommen')} als Reiter zu ihren Seiten. `}
              Zusammen {count(found.events, 'Ereignis', 'Ereignisse')} mit Zeitpunkt oder Zeitraum, Gruppe, Farbe, Symbol, Bild und Verweis auf ihre Seite.
              {found.filled > 0 && ` ${count(found.filled, 'schon vorhandenes Ereignis bekommt', 'schon vorhandene Ereignisse bekommen')} Symbol, Genauigkeit, Deckkraft oder Bild.`} Zeitleisten,
              die schon da sind, bekommen nur, was ihnen fehlt; was du dort geändert hast, bleibt. An deinen Texten ändert sich nichts.
            </p>
          )
        ) : (
          <p className="dialog-text">
            {auto && 'Dieses Projekt stammt aus LegendKeeper; seine Zeitleisten fehlen hier noch. '}
            Wähle deine LegendKeeper-Sicherung (.lk) noch einmal. Weltwerk holt daraus die Zeitleisten mit Spuren und Ereignissen und hängt sie als Reiter an die Seiten,
            zu denen sie gehören.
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
        {done || nothing ? (
          <button type="button" className="btn primary" onClick={auto && onNever && nothing ? onNever : onClose}>
            Schließen
          </button>
        ) : found ? (
          <>
            <button type="button" className="btn" onClick={onClose}>
              Abbrechen
            </button>
            <button type="button" className="btn primary" disabled={busy} onClick={() => void apply()}>
              {busy ? 'Lädt Bilder …' : 'Übernehmen'}
            </button>
          </>
        ) : (
          <>
            {auto && onNever && (
              <button type="button" className="btn" onClick={onNever}>
                Nicht mehr fragen
              </button>
            )}
            <button type="button" className="btn" onClick={onClose}>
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

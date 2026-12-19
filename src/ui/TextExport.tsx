/** „Als Text exportieren …“: die Kampagne als eine lesbare Textdatei, etwa um sie einer KI zu geben. Nur lesen. */
import { useMemo, useState } from 'react';
import { AREA_INFO } from '../domain/areas';
import { buildTextExport, defaultExportOptions, exportCounts, exportPageCount, type TextExportOptions } from '../domain/textExport';
import type { Section } from '../domain/types';
import { flushEditors } from '../editor/flush';
import { baseName, exportFileName, ONLY_IN_APP, TEXT_EXTENSION } from '../storage/projectFile';
import { exportText, isTauri } from '../storage/tauriStore';
import { useApp, useWorkspace } from './context';
import { Dialog } from './Menu';

const pagesText = (n: number): string => (n === 1 ? '1 Seite' : `${n} Seiten`);

export function TextExportDialog({ onClose }: { onClose: () => void }) {
  const ws = useWorkspace();
  const app = useApp();
  const [options, setOptions] = useState<TextExportOptions>(defaultExportOptions);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pages = ws.all();
  const counts = useMemo(() => exportCounts(pages), [pages]);
  const srd = counts.filter((c) => options.sections.has(c.section)).reduce((n, c) => n + c.srd, 0);
  const total = exportPageCount(counts, options);

  const toggle = (section: Section) => {
    const sections = new Set(options.sections);
    if (!sections.delete(section)) sections.add(section);
    setOptions({ ...options, sections });
  };

  const run = async () => {
    if (!isTauri()) {
      setError(ONLY_IN_APP);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const now = new Date();
      const file = await exportText(exportFileName(ws.store.name, now, TEXT_EXTENSION), () => {
        // Was gerade getippt wird, gehört dazu.
        flushEditors();
        const input = { name: ws.store.name, pages: ws.all(), world: ws.world, log: ws.log, events: ws.events, story: ws.story };
        return buildTextExport(input, options, now.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }));
      });
      if (file === null) return;
      app.notify({ text: `Als Text exportiert: ${baseName(file)}` });
      onClose();
    } catch (e) {
      setError(`Export gescheitert: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title="Als Text exportieren" onClose={onClose} width={480}>
      <div className="text-export">
        <p className="dialog-text">
          Eine lesbare Textdatei ohne Bilder, die du zum Beispiel Claude geben kannst. Die Zugänge deiner Spieler sind nie dabei. Zum Sichern nimm
          „Projekt exportieren“.
        </p>
        {counts.map((c) => (
          <label key={c.section} className="w1-check">
            <input type="checkbox" checked={options.sections.has(c.section)} onChange={() => toggle(c.section)} />
            <span>
              {AREA_INFO[c.section].name} <span className="muted">· {pagesText(c.own + (options.untouchedSrd ? c.srd : 0))}</span>
            </span>
          </label>
        ))}
        <label className="w1-check">
          <input type="checkbox" checked={options.chronicle} onChange={() => setOptions({ ...options, chronicle: !options.chronicle })} />
          <span>Chronik <span className="muted">· Mitschrift, Ereignisse, Fragen, Ideen</span></span>
        </label>
        <div className="text-export-more">
          <label className="w1-check">
            <input type="checkbox" checked={options.secrets} onChange={() => setOptions({ ...options, secrets: !options.secrets })} />
            <span>Geheimnis-Blöcke mitnehmen</span>
          </label>
          {srd > 0 && (
            <label className="w1-check">
              <input type="checkbox" checked={options.untouchedSrd} onChange={() => setOptions({ ...options, untouchedSrd: !options.untouchedSrd })} />
              <span>Auch unveränderte SRD-Seiten <span className="muted">· {pagesText(srd)}, macht die Datei viel größer</span></span>
            </label>
          )}
        </div>
        {error && <p className="dialog-text danger-text">{error}</p>}
      </div>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>Abbrechen</button>
        <button type="button" className="btn primary" disabled={busy || (total === 0 && !options.chronicle)} onClick={() => void run()}>
          {total > 0 ? `${pagesText(total)} exportieren …` : 'Exportieren …'}
        </button>
      </div>
    </Dialog>
  );
}

import { FileInput, FolderOpen, FolderPlus, MonitorSmartphone, PackageOpen } from 'lucide-react';
import { useRef, useState } from 'react';
import type { ImportOutcome } from '../import/runImport';
import { ONLY_IN_APP } from '../storage/projectFile';
import type { RecentCampaign } from '../storage/store';
import { isTauri } from '../storage/tauriStore';

interface Props {
  recent: RecentCampaign[];
  error: string | null;
  busy: boolean;
  onOpenDir: (dir: string) => void;
  onCreate: (parentDir: string, name: string) => void;
  onPreview: () => void;
  onForget: (dir: string) => void;
  importState: ImportState | null;
  onImportFile: (file: File) => void;
  onImportOpen: (dir: string) => void;
  /** Projekt aus einer .weltwerk-Datei öffnen. */
  onOpenProjectFile: () => void;
}

export type ImportState =
  | { phase: 'working'; done: number; total: number }
  | { phase: 'done'; outcome: ImportOutcome; dir: string };

const TAB_KINDS: Record<string, string> = { map: 'Karte', time: 'Zeitleiste', board: 'Tafel' };

export async function pickFolder(title: string): Promise<string | null> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const res = await open({ directory: true, multiple: false, title });
  return typeof res === 'string' ? res : null;
}

/** Projektübersicht: Projekt öffnen, neu anlegen oder aus LegendKeeper übernehmen. */
export function StartScreen(props: Props) {
  const { recent, error, busy, onOpenDir, onCreate, onPreview, onForget, importState } = props;
  const [name, setName] = useState('');
  const [previewHint, setPreviewHint] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const tauri = isTauri();
  if (importState) return <ImportView state={importState} onOpen={props.onImportOpen} />;
  return (
    <div className="start">
      <div className="start-card">
        <h1 className="start-title">Weltwerk</h1>
        <p className="muted start-sub">Deine Welt, deine Geschichte.</p>

        {tauri ? (
          <>
            {recent.length > 0 && (
              <div className="start-recent">
                <div className="start-label">Deine Projekte</div>
                {recent.map((r) => (
                  <div key={r.dir} className="start-recent-row">
                    <button type="button" className="start-recent-open" disabled={busy} onClick={() => onOpenDir(r.dir)}>
                      <span className="start-recent-name">{r.name}</span>
                      <span className="start-recent-dir">{r.dir}</span>
                    </button>
                    <button type="button" className="icon-btn" title="Aus der Liste nehmen (Dateien bleiben)" onClick={() => onForget(r.dir)}>×</button>
                  </div>
                ))}
              </div>
            )}
            <button
              type="button"
              className="btn wide"
              disabled={busy}
              onClick={() => void pickFolder('Projektordner wählen').then((d) => d && onOpenDir(d))}
            >
              <FolderOpen size={16} /> Projektordner öffnen …
            </button>
            <button type="button" className="btn wide" disabled={busy} onClick={props.onOpenProjectFile}>
              <PackageOpen size={16} /> Projektdatei (.weltwerk) öffnen …
            </button>
            <div className="start-new">
              <div className="start-label">Neues Projekt</div>
              <input className="input" placeholder="Name des Projekts" value={name} onChange={(e) => setName(e.target.value)} />
              <button
                type="button"
                className="btn wide primary"
                disabled={busy || name.trim() === ''}
                onClick={() => void pickFolder('Wo soll der Projektordner liegen?').then((d) => d && onCreate(d, name.trim()))}
              >
                <FolderPlus size={16} /> Ort wählen und anlegen …
              </button>
              <p className="muted small">Es entsteht ein Ordner mit diesem Namen. Darin liegen die Projektdatei und ein Ordner für Bilder.</p>
            </div>
            <div className="start-new">
              <div className="start-label">Aus LegendKeeper übernehmen</div>
              <input
                ref={fileInput}
                type="file"
                accept=".lk"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) props.onImportFile(file);
                }}
              />
              <button type="button" className="btn wide" disabled={busy} onClick={() => fileInput.current?.click()}>
                <FileInput size={16} /> Sicherung (.lk) wählen …
              </button>
              <p className="muted small">
                Aus der Sicherung entsteht ein neues Projekt mit allen Seiten, Bildern und Seitenleisten. LegendKeeper selbst bleibt unverändert.
              </p>
            </div>
          </>
        ) : (
          <>
            <p className="muted small">
              Das ist die Browser-Vorschau. Geschriebenes bleibt nur in diesem Browser. Das richtige Projekt liegt in der installierten App.
            </p>
            <button type="button" className="btn wide primary" disabled={busy} onClick={onPreview}>
              <MonitorSmartphone size={16} /> Vorschau öffnen
            </button>
            <button type="button" className="btn wide" onClick={() => setPreviewHint(true)}>
              <PackageOpen size={16} /> Projekt aus Datei öffnen …
            </button>
            {previewHint && <p className="muted small">{ONLY_IN_APP}</p>}
          </>
        )}
        {error && <div className="start-error">{error}</div>}
      </div>
    </div>
  );
}

function ImportView({ state, onOpen }: { state: ImportState; onOpen: (dir: string) => void }) {
  if (state.phase === 'working') {
    const pct = state.total ? Math.round((state.done / state.total) * 100) : 0;
    return (
      <div className="start">
        <div className="start-card">
          <h1 className="start-title">Übernahme läuft</h1>
          <p className="muted start-sub">
            {state.total ? `Bilder werden geladen: ${state.done} von ${state.total}` : 'Seiten werden vorbereitet …'}
          </p>
          <div className="import-bar"><div className="import-bar-fill" style={{ width: `${pct}%` }} /></div>
          <p className="muted small">Bitte das Fenster offen lassen.</p>
        </div>
      </div>
    );
  }
  const o = state.outcome;
  return (
    <div className="start">
      <div className="start-card">
        <h1 className="start-title">Übernommen</h1>
        <p className="start-sub">
          {o.pages} Seiten und {o.images} Bilder sind jetzt in deinem Projekt.
        </p>
        {o.failedImages > 0 && (
          <p className="muted small">
            {o.failedImages} Bilder ließen sich nicht laden. Im Text werden sie weiter aus dem Netz gezeigt; Banner und Bilder der Seitenleiste fehlen dort.
          </p>
        )}
        {o.skippedTabs.length > 0 && (
          <div className="import-skipped">
            <div className="start-label">Noch nicht übernommen</div>
            <p className="muted small">Karten, Zeitleisten und Tafeln gibt es in Weltwerk noch nicht. Diese Reiter sind in LegendKeeper geblieben:</p>
            <ul className="muted small">
              {o.skippedTabs.map((t, i) => (
                <li key={i}>{t.page} · {t.tab || TAB_KINDS[t.kind]} ({TAB_KINDS[t.kind] ?? t.kind})</li>
              ))}
            </ul>
          </div>
        )}
        <button type="button" className="btn wide primary" onClick={() => onOpen(state.dir)}>
          <FolderOpen size={16} /> Projekt öffnen
        </button>
      </div>
    </div>
  );
}

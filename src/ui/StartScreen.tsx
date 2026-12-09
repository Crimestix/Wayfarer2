import { FolderOpen, FolderPlus, MonitorSmartphone } from 'lucide-react';
import { useState } from 'react';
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
}

async function pickFolder(title: string): Promise<string | null> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const res = await open({ directory: true, multiple: false, title });
  return typeof res === 'string' ? res : null;
}

/** Erster Bildschirm: Kampagne öffnen oder neu anlegen. */
export function StartScreen({ recent, error, busy, onOpenDir, onCreate, onPreview, onForget }: Props) {
  const [name, setName] = useState('');
  const tauri = isTauri();
  return (
    <div className="start">
      <div className="start-card">
        <h1 className="start-title">Wayfarer</h1>
        <p className="muted start-sub">Deine Welt, deine Geschichte.</p>

        {tauri ? (
          <>
            {recent.length > 0 && (
              <div className="start-recent">
                <div className="start-label">Zuletzt geöffnet</div>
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
              onClick={() => void pickFolder('Kampagnenordner wählen').then((d) => d && onOpenDir(d))}
            >
              <FolderOpen size={16} /> Kampagne öffnen …
            </button>
            <div className="start-new">
              <div className="start-label">Neue Kampagne</div>
              <input className="input" placeholder="Name der Kampagne" value={name} onChange={(e) => setName(e.target.value)} />
              <button
                type="button"
                className="btn wide primary"
                disabled={busy || name.trim() === ''}
                onClick={() => void pickFolder('Wo soll der Kampagnenordner liegen?').then((d) => d && onCreate(d, name.trim()))}
              >
                <FolderPlus size={16} /> Ort wählen und anlegen …
              </button>
              <p className="muted small">Es entsteht ein Ordner mit diesem Namen. Darin liegen die Kampagnendatei und ein Ordner für Bilder.</p>
            </div>
          </>
        ) : (
          <>
            <p className="muted small">
              Das ist die Browser-Vorschau. Geschriebenes bleibt nur in diesem Browser. Die richtige Kampagne liegt in der installierten App.
            </p>
            <button type="button" className="btn wide primary" disabled={busy} onClick={onPreview}>
              <MonitorSmartphone size={16} /> Vorschau öffnen
            </button>
          </>
        )}
        {error && <div className="start-error">{error}</div>}
      </div>
    </div>
  );
}

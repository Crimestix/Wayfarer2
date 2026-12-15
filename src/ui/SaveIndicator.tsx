import { useWorkspace } from './context';

/** „Gespeichert“ / „Speichert …“ / Fehler – unten links im Baum und unten am Tisch. */
export function SaveIndicator() {
  const ws = useWorkspace();
  const text = ws.saveState === 'error' ? 'Speichern gescheitert – neuer Versuch …' : ws.saveState === 'saved' ? 'Gespeichert' : 'Speichert …';
  return (
    <span className={`save-state ${ws.saveState}`} title={ws.lastError ?? undefined}>
      {text}
    </span>
  );
}

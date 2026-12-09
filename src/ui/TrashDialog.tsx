import { RotateCcw, Trash } from 'lucide-react';
import { useState } from 'react';
import { displayTitle } from '../domain/pages';
import { purgeIds, restore, trashEntries } from '../domain/tree';
import { useApp, useWorkspace } from './context';
import { PageIcon } from './icons';
import { Dialog } from './Menu';

const when = (t: number) =>
  new Date(t).toLocaleString('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Papierkorb: wiederherstellen oder (nach Rückfrage) endgültig löschen. */
export function TrashDialog({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const entries = trashEntries(ws.all());
  const [confirm, setConfirm] = useState<string | null>(null);

  return (
    <Dialog title="Papierkorb" onClose={onClose} width={560}>
      {entries.length === 0 && <div className="search-empty">Der Papierkorb ist leer.</div>}
      <div className="trash-list">
        {entries.map((p) => {
          const count = purgeIds(ws.all(), p.id).length;
          return (
            <div key={p.id} className="trash-row">
              <PageIcon name={p.icon} size={15} />
              <span className="trash-title">
                {displayTitle(p)}
                {count > 1 && <span className="muted"> mit {count - 1} Unterseite{count > 2 ? 'n' : ''}</span>}
              </span>
              <span className="muted trash-when">{p.deletedAt ? when(p.deletedAt) : ''}</span>
              {confirm === p.id ? (
                <>
                  <span className="danger-text">Endgültig löschen?</span>
                  <button type="button" className="btn danger" onClick={() => { ws.remove(purgeIds(ws.all(), p.id)); setConfirm(null); }}>Ja, löschen</button>
                  <button type="button" className="btn" onClick={() => setConfirm(null)}>Nein</button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      ws.put(restore(ws.all(), p.id, Date.now()), { immediate: true });
                      onClose();
                      app.openPage(p.id);
                    }}
                  >
                    <RotateCcw size={13} /> Wiederherstellen
                  </button>
                  <button type="button" className="icon-btn" title="Endgültig löschen" onClick={() => setConfirm(p.id)}>
                    <Trash size={14} />
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
    </Dialog>
  );
}

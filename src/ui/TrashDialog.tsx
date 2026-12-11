import { RotateCcw, Trash } from 'lucide-react';
import { Fragment, useState } from 'react';
import { displayTitle } from '../domain/pages';
import { eventsAtPlaces, pruneEventRefs } from '../domain/events';
import { keepMembersOnPurge } from '../domain/home';
import { purgeCleanup, purgeIds, purgeKindLoss, restore, trashEntries } from '../domain/tree';
import { useApp, useWorkspace } from './context';
import { PageIcon } from './icons';
import { Dialog } from './Menu';
import { storyIcon } from '../domain/story';

const when = (t: number) =>
  new Date(t).toLocaleString('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Papierkorb: wiederherstellen oder (nach Rückfrage) endgültig löschen. */
export function TrashDialog({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const entries = trashEntries(ws.all());
  const [confirm, setConfirm] = useState<string | null>(null);

  const purge = (id: string) => {
    const all = ws.all();
    const ids = purgeIds(all, id);
    // Erst sichern, was an der verschwindenden Seite hing: Kategorien behalten ihre Seiten als Handliste.
    const cats = ws.layout.home.categories;
    const kept = keepMembersOnPurge(cats, all, ids);
    if (kept !== cats) ws.setLayout({ ...ws.layout, home: { ...ws.layout.home, categories: kept } });
    // Ereignisse bleiben im Kalender; nur der Verweis auf die verschwindende Seite fällt weg. Ihr Ort bleibt
    // eingetragen – sie gelten am Spieltisch nicht plötzlich überall.
    ws.setEvents(pruneEventRefs(ws.events, ids));
    ws.put(purgeCleanup(all, ids), { immediate: true });
    ws.remove(ids);
    setConfirm(null);
  };

  return (
    <Dialog title="Papierkorb" onClose={onClose} width={560}>
      {entries.length === 0 && <div className="search-empty">Der Papierkorb ist leer.</div>}
      <div className="trash-list">
        {entries.map((p) => {
          const ids = purgeIds(ws.all(), p.id);
          const count = ids.length;
          const loss = confirm === p.id ? purgeKindLoss(ws.all(), ids) : 0;
          const placed = confirm === p.id ? eventsAtPlaces(ws.events, ids) : 0;
          return (
            <Fragment key={p.id}>
            <div className="trash-row">
              <PageIcon name={storyIcon(p)} size={15} />
              <span className="trash-title">
                {displayTitle(p)}
                {count > 1 && <span className="muted"> mit {count - 1} Unterseite{count > 2 ? 'n' : ''}</span>}
              </span>
              <span className="muted trash-when">{p.deletedAt ? when(p.deletedAt) : ''}</span>
              {confirm === p.id ? (
                <>
                  <span className="danger-text">Endgültig löschen?</span>
                  <button type="button" className="btn danger" onClick={() => purge(p.id)}>Ja, löschen</button>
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
            {loss > 0 && (
              <p className="trash-note">
                {loss} {loss === 1 ? 'Seite verliert' : 'Seiten verlieren'} dadurch diese Art. Die Seiten selbst bleiben, mit Text und Feldern, und stehen weiter in ihren Kategorien.
              </p>
            )}
            {placed > 0 && (
              <p className="trash-note">
                {placed === 1 ? 'Ein Ereignis findet' : `${placed} Ereignisse finden`} hier statt. {placed === 1 ? 'Es bleibt' : 'Sie bleiben'} im Kalender, {placed === 1 ? 'erscheint' : 'erscheinen'} am
                Spieltisch aber nicht mehr von selbst, bis {placed === 1 ? 'es' : 'sie'} dort einen neuen Ort {placed === 1 ? 'bekommt' : 'bekommen'}.
              </p>
            )}
            </Fragment>
          );
        })}
      </div>
    </Dialog>
  );
}

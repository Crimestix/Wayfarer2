/**
 * „Gezeigt“: was der Spielleiter gerade zeigt (Titel und Bild), darunter „Bisher gezeigt“ zum Nachblättern.
 */
import { useEffect, useRef, useState } from 'react';
import type { ShownItem } from '../../src/domain/playerProtocol';
import { inviteImageUrl } from '../../src/domain/playerSession';
import type { PlayerInvite } from '../session';

function Picture({ invite, item, onClose }: { invite: PlayerInvite; item: ShownItem; onClose?: () => void }) {
  const [big, setBig] = useState(false);
  return (
    <figure className="picture">
      {item.image ? (
        <img className={big ? 'big' : ''} src={inviteImageUrl(invite, item.image)} alt={item.title} onClick={() => setBig((b) => !b)} />
      ) : (
        <div className="no-image" />
      )}
      <figcaption>
        <span>{item.title}</span>
        {onClose && (
          <button type="button" className="text-btn" onClick={onClose}>
            Schließen
          </button>
        )}
      </figcaption>
    </figure>
  );
}

export function Shown({ invite, shown, past, offline }: { invite: PlayerInvite; shown: ShownItem | null; past: ShownItem[]; offline?: boolean }) {
  const [looking, setLooking] = useState<ShownItem | null>(null);
  const lastShown = useRef<string | null>(null);

  // Etwas Neues vom Spielleiter geht vor dem Blättern in „Bisher gezeigt“.
  useEffect(() => {
    if (shown && shown.id !== lastShown.current) setLooking(null);
    lastShown.current = shown?.id ?? null;
  }, [shown]);

  const others = past.filter((p) => p.id !== shown?.id);
  return (
    <>
      <section className="stage">
        {looking ? (
          <Picture invite={invite} item={looking} onClose={() => setLooking(null)} />
        ) : shown ? (
          <Picture invite={invite} item={shown} />
        ) : (
          <p className="quiet">{offline ? 'Ohne Verbindung zum Tisch. Was der Spielleiter zeigt, erscheint hier, sobald sie wieder steht.' : 'Gerade wird nichts gezeigt.'}</p>
        )}
      </section>
      {others.length > 0 && (
        <section className="past">
          <h2>Bisher gezeigt</h2>
          <div className="grid">
            {others.map((p) => (
              <button key={p.id} type="button" className={`tile${looking?.id === p.id ? ' on' : ''}`} onClick={() => setLooking(p)}>
                {p.image ? <img loading="lazy" src={inviteImageUrl(invite, p.image)} alt="" /> : <span className="tile-empty" />}
                <span>{p.title}</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

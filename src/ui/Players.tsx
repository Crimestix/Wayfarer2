/**
 * Spieler am Tisch: „Spieler einladen …“ (Einrichten, Einladungslink, Geräte) und der Knopf „Zeigen“ an einer Seite.
 * Der Knopf erscheint erst, wenn ein Tisch eingerichtet ist – vorher ändert sich an Weltwerk nichts.
 */
import { Cast, Copy, X } from 'lucide-react';
import { useState } from 'react';
import { displayTitle } from '../domain/pages';
import { inviteLink, shareImages, type ShareImage } from '../domain/playerShare';
import type { Page } from '../domain/types';
import { useApp, useWorkspace } from './context';
import { Dialog, Menu, type MenuEntry } from './Menu';
import { usePlayerLink, type LinkStatus } from './playerLink';

/** Adresse des Dienstes, die beim Einrichten vorgeschlagen wird (leer, bis der Dienst online ist). */
export const DEFAULT_SERVICE_URL = '';

const STATUS_TEXT: Record<LinkStatus, string> = {
  off: 'Nicht eingerichtet',
  connecting: 'Verbinde …',
  online: 'Verbunden',
  offline: 'Keine Verbindung – versuche es wieder …',
  refused: 'Der Dienst kennt diesen Tisch nicht mehr. Lege einen neuen an.',
};

const SOURCE_LABEL: Record<ShareImage['source'], string> = { side: 'Bild der Seitenleiste', banner: 'Banner', text: 'Bild im Text' };

function seen(t: number): string {
  return new Date(t).toLocaleString('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function PlayersDialog({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const { link, state } = usePlayerLink(ws);
  const [url, setUrl] = useState(state.config?.url ?? DEFAULT_SERVICE_URL);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [asking, setAsking] = useState<'new' | 'forget' | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setWorking(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(false);
    }
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      app.notify({ text: 'Einladungslink kopiert.' });
    } catch {
      setError('Die Zwischenablage ließ sich nicht füllen – markiere den Link und kopiere ihn selbst.');
    }
  };

  const cfg = state.config;
  return (
    <Dialog title="Spieler am Tisch" onClose={onClose} width={560}>
      {!cfg || asking === 'new' ? (
        <>
          <p className="dialog-text">
            Die Spieler öffnen einen Einladungslink auf Handy oder Tablet. Danach kannst du an jeder Seite auf „Zeigen“ drücken: Titel und Bild
            erscheinen sofort bei allen. Seitentext und Geheimnisse gehen nie hinaus.
          </p>
          <label className="pl-label" htmlFor="pl-url">
            Adresse des Dienstes
          </label>
          <input id="pl-url" className="input" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} />
          {asking === 'new' && <p className="dialog-text pl-warn">Ein neuer Tisch bekommt einen neuen Einladungslink. Der alte führt danach ins Leere.</p>}
          {error && <p className="dialog-text danger-text">{error}</p>}
          <div className="dialog-actions">
            {asking === 'new' && (
              <button type="button" className="btn" onClick={() => setAsking(null)}>
                Abbrechen
              </button>
            )}
            <button
              type="button"
              className="btn primary"
              disabled={working || url.trim() === ''}
              onClick={() => void run(async () => {
                await link.setUp(url);
                setAsking(null);
              })}
            >
              {working ? 'Lege an …' : 'Tisch anlegen'}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="pl-status">
            <span className={`pl-dot is-${state.status}`} />
            {STATUS_TEXT[state.status]}
          </div>
          <label className="pl-label" htmlFor="pl-invite">
            Einladungslink – an die Spieler schicken
          </label>
          <div className="pl-invite">
            <input id="pl-invite" className="input" readOnly value={inviteLink(cfg)} onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn" onClick={() => void copy(inviteLink(cfg))}>
              <Copy size={14} /> Kopieren
            </button>
          </div>

          <div className="pl-section">Geräte</div>
          {state.players.length === 0 && <p className="dialog-text">Noch niemand ist dem Tisch beigetreten.</p>}
          <ul className="pl-devices">
            {state.players.map((p) => (
              <li key={p.device}>
                <span className={`pl-dot is-${p.online ? 'online' : 'off'}`} />
                <span className="pl-name">{p.name}</span>
                <span className="pl-seen">{p.online ? 'am Tisch' : `zuletzt ${seen(p.lastSeen)}`}</span>
                <button type="button" className="icon-btn" title="Dieses Gerät vom Tisch nehmen" onClick={() => void run(() => link.removeDevice(p.device))}>
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>

          <div className="pl-section">Gezeigt</div>
          <p className="dialog-text">
            {state.shown ? `Gerade: ${state.shown.title}` : 'Gerade wird nichts gezeigt.'}
            {state.history.length > 0 && ` · Bisher gezeigt: ${state.history.length}`}
          </p>
          {error && <p className="dialog-text danger-text">{error}</p>}
          {asking === 'forget' ? (
            <>
              <p className="dialog-text">Weltwerk vergisst diesen Tisch. Der Einladungslink der Spieler führt danach ins Leere; deine Seiten bleiben, wie sie sind.</p>
              <div className="dialog-actions">
                <button type="button" className="btn" onClick={() => setAsking(null)}>
                  Abbrechen
                </button>
                <button type="button" className="btn danger" onClick={() => void run(async () => {
                  await link.forget();
                  setAsking(null);
                })}>
                  Verbindung lösen
                </button>
              </div>
            </>
          ) : (
            <div className="dialog-actions pl-actions">
              <button type="button" className="btn" onClick={() => setAsking('forget')}>
                Verbindung lösen …
              </button>
              <button type="button" className="btn" onClick={() => setAsking('new')}>
                Neuer Tisch …
              </button>
              <span className="grow" />
              {state.shown && (
                <button type="button" className="btn" disabled={working} onClick={() => void run(() => link.hide())}>
                  Ausblenden
                </button>
              )}
              {state.history.length > 0 && (
                <button type="button" className="btn" disabled={working} onClick={() => void run(() => link.clearHistory())}>
                  „Bisher gezeigt“ leeren
                </button>
              )}
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}

/**
 * „Zeigen“ an einer Seite: mit einem Bild sofort, mit mehreren erst die Wahl. Gold, solange diese Seite gezeigt wird.
 */
export function ShowButton({ page }: { page: Page }) {
  const app = useApp();
  const ws = useWorkspace();
  const { link, state } = usePlayerLink(ws);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  if (!state.config) return null;

  const images = shareImages(page);
  const title = displayTitle(page);
  const isShown = state.shown !== null && state.shownPage === page.id;
  const show = (file: string | null) => {
    link.show(page.id, title, file ? app.imageUrl(file) : null).then(
      () => app.notify({ text: `Gezeigt: ${title}` }),
      (e: unknown) => app.notify({ text: e instanceof Error ? e.message : String(e) }),
    );
  };
  const hide = () => {
    link.hide().catch((e: unknown) => app.notify({ text: e instanceof Error ? e.message : String(e) }));
  };

  const entries: MenuEntry[] = [
    ...images.map((img, i): MenuEntry => ({
      label: img.caption.trim() || (images.filter((x) => x.source === img.source).length > 1 ? `${SOURCE_LABEL[img.source]} ${i + 1}` : SOURCE_LABEL[img.source]),
      icon: <img className="pl-thumb" src={app.imageUrl(img.file)} alt="" />,
      onSelect: () => show(img.file),
    })),
    { label: 'Nur den Titel', onSelect: () => show(null) },
    ...(state.shown ? (['separator', { label: 'Ausblenden', note: `Gerade: ${state.shown.title}`, onSelect: hide }] as MenuEntry[]) : []),
  ];

  return (
    <>
      <button
        type="button"
        className={`ghost-btn pl-show${isShown ? ' is-shown' : ''}`}
        disabled={state.busy}
        title={state.status === 'online' ? 'Titel und Bild dieser Seite den Spielern zeigen' : `Spieler: ${STATUS_TEXT[state.status]}`}
        onClick={(e) => {
          if (!isShown && images.length === 1 && images[0]) {
            show(images[0].file);
            return;
          }
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.right, y: r.bottom + 4 });
        }}
      >
        <Cast size={14} /> {state.busy ? 'Zeige …' : isShown ? 'Wird gezeigt' : 'Zeigen'}
      </button>
      {at && <Menu at={at} align="right" entries={entries} onClose={() => setAt(null)} />}
    </>
  );
}

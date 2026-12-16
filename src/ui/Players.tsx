/**
 * Spieler am Tisch: „Spieler einladen …“ (Einrichten, Einladungslink, Geräte) und der Knopf „Zeigen“ an einer Seite.
 * Der Knopf erscheint erst, wenn ein Tisch eingerichtet ist – vorher ändert sich an Weltwerk nichts.
 */
import { Cast, Copy, UserRound, X } from 'lucide-react';
import { useState } from 'react';
import { displayTitle } from '../domain/pages';
import { charPageId } from '../domain/charPage';
import { inviteLink, shareImageLabels, shareImages } from '../domain/playerShare';
import type { PlayerAccount } from '../domain/playerProtocol';
import type { Page } from '../domain/types';
import { useApp, useWorkspace } from './context';
import { Dialog, Menu, type MenuEntry } from './Menu';
import { usePlayerLink, type LinkStatus } from './playerLink';

/** Adresse des Dienstes, die beim Einrichten vorgeschlagen wird (der eigene Dienst bei Cloudflare). */
export const DEFAULT_SERVICE_URL = 'https://weltwerk-spieler.weltwerk-dienst.workers.dev';

const STATUS_TEXT: Record<LinkStatus, string> = {
  off: 'Nicht eingerichtet',
  connecting: 'Verbinde …',
  online: 'Verbunden',
  offline: 'Keine Verbindung – versuche es wieder …',
  refused: 'Der Dienst kennt diesen Tisch nicht mehr. Lege einen neuen an.',
};

function seen(t: number): string {
  return new Date(t).toLocaleString('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

type Asking = 'new' | 'forget' | 'code' | null;

/** Rückfrage an einem Spieler: neuer persönlicher Link (sperrt den alten), sperren oder vom Tisch nehmen. */
type PlayerAsk = { kind: 'key' | 'block' | 'remove'; id: string; name: string } | null;

const NEW_KEY_TEXT =
  'Der bisherige persönliche Link dieses Spielers gilt danach nicht mehr – seine Geräte werden getrennt. Den neuen Link kopiert Weltwerk dir gleich, du schickst ihn ihm. Hat er die App auf dem Startbildschirm, fügt er den Link dort einmal ein; danach öffnet das Symbol wieder seinen Bogen. Seine Figuren bleiben.';
const BLOCK_TEXT = 'Der persönliche Link gilt dann nicht mehr, seine Geräte werden getrennt. Die Figuren bleiben beim Dienst und in Weltwerk. Wieder hinein kommt er nur mit einem neuen persönlichen Link von dir.';
const REMOVE_TEXT =
  'Weltwerk holt zuerst seine Figuren ab; ihre Seiten bleiben in der Gruppe. Danach löscht der Dienst den Spieler, seine Geräte und seine Figuren – sein Platz am Tisch wird frei. Was er ohne Netz eingetragen und noch nicht gesendet hat, kommt danach nicht mehr an.';
/** Vor dem Löschen eines Tisches: was Weltwerk nicht sichern kann. */
const OFFLINE_WARNING = 'Was ein Spieler ohne Netz eingetragen und noch nicht gesendet hat, kommt danach nicht mehr an – am besten, solange alle verbunden sind.';

/** Geräte eines Spielers: „2 Geräte: iPhone · Browser, iPhone · Startbildschirm“. */
function devicesText(devices: PlayerAccount['devices']): string {
  if (devices.length === 0) return 'Kein Gerät';
  const names = devices.map((d) => (d.online ? `${d.name} (verbunden)` : d.name)).join(', ');
  return devices.length === 1 ? `1 Gerät: ${names}` : `${devices.length} Geräte: ${names}`;
}

/** Eine Person am Tisch: Name, Geräte, Figuren (mit Verweis auf ihre Seite) und was der Spielleiter tun kann. */
function AccountRow({ account, working, onAsk, onCopy, onUnblock }: { account: PlayerAccount; working: boolean; onAsk: (a: PlayerAsk) => void; onCopy: (link: string) => void; onUnblock: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const { link } = usePlayerLink(ws);
  const personal = link.personalLinkOf(account.id);
  return (
    <li className="pl-account">
      <div className="pl-account-head">
        <span className={`pl-dot is-${account.blocked ? 'refused' : account.online ? 'online' : 'off'}`} />
        <span className="pl-name">{account.name}</span>
        <span className="pl-seen">{account.blocked ? 'gesperrt' : account.online ? 'am Tisch' : account.lastSeen ? `zuletzt ${seen(account.lastSeen)}` : 'noch nie verbunden'}</span>
      </div>
      <div className="pl-account-body">
        <span className="pl-meta">
          {devicesText(account.devices)}
        </span>
        <span className="pl-chars">
          {account.chars.length === 0 && <span className="pl-meta">Noch keine Figur</span>}
          {account.chars.map((c) => {
            const page = ws.get(charPageId(c.id));
            return page ? (
              <button type="button" key={c.id} className="pl-char" title="Seite der Figur öffnen" onClick={() => app.openPage(page.id)}>
                <UserRound size={13} /> {displayTitle(page) || c.name || 'Figur'}
              </button>
            ) : (
              <span key={c.id} className="pl-meta" title="Kommt beim nächsten Abgleich in die Gruppe">
                {c.name || 'Figur'} (wird geholt …)
              </span>
            );
          })}
        </span>
      </div>
      <div className="pl-account-actions">
        {personal && !account.blocked && (
          <button type="button" className="btn small" onClick={() => onCopy(personal)} title="Für ein neues Gerät oder ein gelöschtes Symbol auf dem Startbildschirm">
            <Copy size={13} /> Persönlichen Link kopieren
          </button>
        )}
        <button
          type="button"
          className="btn small"
          disabled={working}
          onClick={() => onAsk({ kind: 'key', id: account.id, name: account.name })}
          title={personal ? 'Sperrt den bisherigen persönlichen Link' : 'Weltwerk hat seinen Link noch nicht abgeholt – ein neuer sperrt den bisherigen'}
        >
          Neuer persönlicher Link …
        </button>
        {account.blocked ? (
          <button type="button" className="btn small" disabled={working} onClick={onUnblock} title="Der bisherige persönliche Link gilt wieder">
            Entsperren
          </button>
        ) : (
          <button type="button" className="btn small" disabled={working} onClick={() => onAsk({ kind: 'block', id: account.id, name: account.name })}>
            Sperren …
          </button>
        )}
        <button type="button" className="btn small" disabled={working} onClick={() => onAsk({ kind: 'remove', id: account.id, name: account.name })} title="Gibt seinen Platz am Tisch frei">
          Entfernen …
        </button>
      </div>
    </li>
  );
}

export function PlayersDialog({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const { link, state } = usePlayerLink(ws);
  const [url, setUrl] = useState(state.config?.url ?? DEFAULT_SERVICE_URL);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [asking, setAsking] = useState<Asking>(null);
  const [playerAsk, setPlayerAsk] = useState<PlayerAsk>(null);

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

  const copy = async (text: string, done = 'Einladungslink kopiert.') => {
    try {
      await navigator.clipboard.writeText(text);
      app.notify({ text: done });
    } catch {
      setError('Die Zwischenablage ließ sich nicht füllen – markiere den Link und kopiere ihn selbst.');
    }
  };

  const cfg = state.config;
  if (!cfg || asking === 'new') {
    return (
      <Dialog title="Spieler am Tisch" onClose={onClose} width={560}>
        <p className="dialog-text">
          Die Spieler öffnen einen Einladungslink auf Handy oder Tablet. Danach kannst du an jeder Seite auf „Zeigen“ drücken: Titel und Bild erscheinen
          sofort bei allen. Seitentext und Geheimnisse gehen nie hinaus.
        </p>
        <label className="pl-label" htmlFor="pl-url">
          Adresse des Dienstes
        </label>
        <input id="pl-url" className="input" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} />
        {asking === 'new' && (
          <p className="dialog-text pl-warn">
            Der alte Tisch wird dabei gelöscht, mit allem, was gezeigt wurde. Vorher holt Weltwerk alle Figuren der Spieler ab und speichert sie in der Gruppe. Die
            Spieler brauchen danach den neuen Link und legen ihre Figur dort neu an – die alten Seiten bleiben in der Gruppe. {OFFLINE_WARNING}
          </p>
        )}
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
            onClick={() =>
              void run(async () => {
                await link.setUp(url);
                setAsking(null);
              })
            }
          >
            {working ? (cfg ? 'Sichere Figuren …' : 'Lege an …') : 'Tisch anlegen'}
          </button>
        </div>
      </Dialog>
    );
  }

  const accounts = state.accounts;
  // Geräte ohne Spieler: nur über den Einladungslink verbunden (sehen „Zeigen“, haben keinen Bogen).
  const loose = accounts.length > 0 ? state.players.filter((p) => !p.player) : state.players;

  const answerPlayer = (ask: NonNullable<PlayerAsk>) =>
    void run(async () => {
      if (ask.kind === 'key') {
        const personal = await link.newPlayerLink(ask.id);
        await copy(personal, `Neuer persönlicher Link für ${ask.name} kopiert.`);
      } else if (ask.kind === 'remove') {
        await link.removePlayer(ask.id);
        app.notify({ text: `${ask.name} ist nicht mehr am Tisch.` });
      } else {
        await link.blockPlayer(ask.id, true);
        app.notify({ text: `${ask.name} ist gesperrt.` });
      }
      setPlayerAsk(null);
    });

  return (
    <Dialog title="Spieler am Tisch" onClose={onClose} width={620}>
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

      {accounts.length > 0 && (
        <>
          <div className="pl-section">Spieler</div>
          <ul className="pl-accounts">
            {accounts.map((a) =>
              playerAsk?.id === a.id ? (
                <li key={a.id} className="pl-account">
                  <p className="dialog-text">
                    <b>{a.name}:</b> {playerAsk.kind === 'key' ? NEW_KEY_TEXT : playerAsk.kind === 'remove' ? REMOVE_TEXT : BLOCK_TEXT}
                  </p>
                  <div className="dialog-actions">
                    <button type="button" className="btn" onClick={() => setPlayerAsk(null)}>
                      Abbrechen
                    </button>
                    <button type="button" className={`btn ${playerAsk.kind === 'key' ? 'primary' : 'danger'}`} disabled={working} onClick={() => answerPlayer(playerAsk)}>
                      {playerAsk.kind === 'key' ? 'Neuen Link erzeugen und kopieren' : playerAsk.kind === 'remove' ? (working ? 'Sichere Figuren …' : 'Vom Tisch nehmen') : 'Sperren'}
                    </button>
                  </div>
                </li>
              ) : (
                <AccountRow
                  key={a.id}
                  account={a}
                  working={working}
                  onAsk={setPlayerAsk}
                  onCopy={(personal) => void copy(personal, `Persönlicher Link für ${a.name} kopiert.`)}
                  onUnblock={() => void run(() => link.blockPlayer(a.id, false))}
                />
              ),
            )}
          </ul>
        </>
      )}

      <div className="pl-section">{accounts.length > 0 ? 'Geräte nur mit Einladungslink' : 'Geräte'}</div>
      {loose.length === 0 && <p className="dialog-text">{accounts.length > 0 ? 'Keine.' : 'Noch niemand ist dem Tisch beigetreten.'}</p>}
      <ul className="pl-devices">
        {loose.map((p) => (
          <li key={p.device}>
            <span className={`pl-dot is-${p.online ? 'online' : 'off'}`} />
            <span className="pl-name">{p.name}</span>
            <span className="pl-seen">{p.online ? 'am Tisch' : `zuletzt ${seen(p.lastSeen)}`}</span>
            <button
              type="button"
              className="icon-btn"
              title="Verbindung trennen und aus der Liste nehmen – mit dem Einladungslink kann das Gerät wieder beitreten"
              onClick={() => void run(() => link.disconnectDevice(p.device))}
            >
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
      {state.problem && (
        <p className="dialog-text pl-problem">
          {state.problem}{' '}
          <button type="button" className="btn small" onClick={() => link.clearProblem()}>
            Ausblenden
          </button>
        </p>
      )}
      {error && <p className="dialog-text danger-text">{error}</p>}
      {asking === 'forget' || asking === 'code' ? (
        <>
          <p className="dialog-text">
            {asking === 'forget'
              ? `Weltwerk holt zuerst alle Figuren der Spieler ab und speichert sie in der Gruppe. Danach wird der Tisch beim Dienst gelöscht, mit allem, was gezeigt wurde; die Links der Spieler führen ins Leere. Deine Seiten bleiben, wie sie sind. ${OFFLINE_WARNING}`
              : 'Der bisherige Einladungslink gilt nicht mehr; Geräte, die nur mit ihm verbunden sind, werden getrennt. Spieler mit persönlichem Link bleiben dabei, ihre Figuren auch. „Bisher gezeigt“ bleibt.'}
          </p>
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={() => setAsking(null)}>
              Abbrechen
            </button>
            {asking === 'forget' ? (
              <button
                type="button"
                className="btn danger"
                disabled={working}
                onClick={() =>
                  void run(async () => {
                    await link.forget();
                    setAsking(null);
                    setUrl(DEFAULT_SERVICE_URL);
                  })
                }
              >
                {working ? 'Sichere Figuren …' : 'Tisch löschen'}
              </button>
            ) : (
              <button
                type="button"
                className="btn primary"
                disabled={working}
                onClick={() =>
                  void run(async () => {
                    await link.newCode();
                    setAsking(null);
                  })
                }
              >
                Neuen Link erzeugen
              </button>
            )}
          </div>
        </>
      ) : (
        <div className="dialog-actions pl-actions">
          <button type="button" className="btn" onClick={() => setAsking('forget')}>
            Tisch löschen …
          </button>
          <button type="button" className="btn" onClick={() => setAsking('code')} title="Wenn jemand den Einladungslink nicht mehr haben soll">
            Neuer Einladungslink …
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
    </Dialog>
  );
}

/**
 * „Zeigen“ an einer Seite: mit einem Bild sofort, mit mehreren erst die Wahl. Gold, solange genau dieses Zeigen steht.
 * Vorlagen zeigen nichts.
 */
export function ShowButton({ page }: { page: Page }) {
  const app = useApp();
  const ws = useWorkspace();
  const { link, state } = usePlayerLink(ws);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  if (!state.config || page.isTemplate) return null;

  const images = shareImages(page);
  const labels = shareImageLabels(images);
  const title = displayTitle(page);
  const isShown = state.shown !== null && state.shownFor?.page === page.id && state.shownFor.id === state.shown.id;
  const fail = (e: unknown) => app.notify({ text: e instanceof Error ? e.message : String(e) });
  const show = (file: string | null) => {
    link.show(page.id, title, file ? app.imageUrl(file) : null).then(() => app.notify({ text: `Gezeigt: ${title}` }), fail);
  };
  const hide = () => {
    link.hide().catch(fail);
  };

  const entries: MenuEntry[] = [
    ...images.map(
      (img, i): MenuEntry => ({
        label: labels[i] ?? '',
        icon: <img className="pl-thumb" src={app.imageUrl(img.file)} alt="" />,
        onSelect: () => show(img.file),
      }),
    ),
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

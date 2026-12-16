/**
 * Ankommen: Einladungslink → Name → beitreten (persönlicher Spieler). Ohne Link: einen Link einfügen – auch den
 * persönlichen, den der Spielleiter für ein neues Gerät schickt. Dazu der Hinweis „Zum Home-Bildschirm“.
 */
import { useState } from 'react';
import { PLAYER_NAME_MAX } from '../../src/domain/playerProtocol';
import { readInviteLink, type Invite } from '../../src/domain/playerSession';
import { isIos, isIpad, join, rememberedName, type PlayerInvite } from '../session';

export function Join({ table, code, onJoined }: { table: string; code: string; onJoined: (i: PlayerInvite) => void }) {
  const [value, setValue] = useState(rememberedName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const name = value.trim();
  return (
    <main className="center">
      <form
        className="name-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name || busy) return;
          setBusy(true);
          setError('');
          void join(table, code, name).then((r) => {
            setBusy(false);
            if ('ok' in r) onJoined(r.ok);
            else setError(r.error);
          });
        }}
      >
        <h1>Weltwerk</h1>
        <label htmlFor="name">Wie soll der Spielleiter dich sehen?</label>
        <input
          id="name"
          autoFocus
          autoComplete="nickname"
          maxLength={PLAYER_NAME_MAX}
          placeholder="Dein Name"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        {error && <p className="lead warn">{error}</p>}
        <button type="submit" className="main-btn" disabled={!name || busy}>
          {busy ? 'Einen Moment …' : 'An den Tisch'}
        </button>
      </form>
    </main>
  );
}

/** Ohne Einladung (oder mit einem Link, der nicht mehr gilt): einen Link vom Spielleiter einfügen. */
export function PasteInvite({ text, onInvite }: { text?: string; onInvite: (i: Invite) => void }) {
  const [value, setValue] = useState('');
  const parsed = readInviteLink(value);
  return (
    <main className="center">
      <form
        className="name-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (parsed) onInvite(parsed);
        }}
      >
        <h1>Weltwerk</h1>
        {text && <p className="lead">{text}</p>}
        <label htmlFor="invite">Öffne den Link deines Spielleiters – oder füge ihn hier ein:</label>
        <input id="invite" autoComplete="off" inputMode="url" placeholder="https://…" value={value} onChange={(e) => setValue(e.target.value)} />
        {value.trim() !== '' && !parsed && <p className="lead warn">Das ist kein vollständiger Link vom Spielleiter.</p>}
        <button type="submit" className="main-btn" disabled={!parsed}>
          An den Tisch
        </button>
      </form>
    </main>
  );
}

/** Nach dem Beitreten (oder einem neuen persönlichen Link): die App jetzt auf den Startbildschirm legen – dann kennt das Symbol den Spieler. */
export function HomeHint({ onDone }: { onDone: () => void }) {
  return (
    <div className="home-hint" role="note">
      <div>
        <strong>Jetzt zum Home-Bildschirm hinzufügen</strong>
        <p>
          {isIpad()
            ? 'iPad: oben rechts auf „Teilen“ tippen, dann „Zum Home-Bildschirm“. '
            : isIos()
              ? 'iPhone: unten auf „Teilen“ tippen (oder auf „…“ und dann „Teilen“), dann „Zum Home-Bildschirm“. '
              : 'Im Menü des Browsers „Zum Startbildschirm hinzufügen“ wählen. '}
          Das Symbol öffnet danach immer direkt deinen Bogen.
        </p>
      </div>
      <button type="button" className="text-btn" onClick={onDone}>
        Verstanden
      </button>
    </div>
  );
}

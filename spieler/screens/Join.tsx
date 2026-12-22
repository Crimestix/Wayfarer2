/**
 * Ankommen: Einladungslink → Name → beitreten (persönlicher Spieler). Ohne Link: einen Link einfügen – auch den
 * persönlichen, den der Spielleiter für ein neues Gerät schickt. Dazu der Hinweis „Zum Home-Bildschirm“.
 */
import '../levelup.css';
import { useEffect, useRef, useState } from 'react';
import { PLAYER_NAME_MAX } from '../../src/domain/playerProtocol';
import { readInviteLink, type Invite } from '../../src/domain/playerSession';
import { isIos, isIpad, join, rememberedName, type PlayerInvite } from '../session';

export function Join({ table, code, onJoined }: { table: string; code: string; onJoined: (i: PlayerInvite) => void }) {
  const [value, setValue] = useState(rememberedName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const name = value.trim();
  // Ein neuer Link in der offenen App: die alte Meldung gilt nicht mehr, der getippte Name bleibt.
  useEffect(() => setError(''), [table, code]);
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

/**
 * Nach dem Beitreten (oder einem neuen persönlichen Link): die App auf den Startbildschirm legen – dann kennt das Symbol
 * den Spieler. Einmal klein unten über der Reiterleiste; weggetippt kommt er nicht wieder (session.dismissHomeHint).
 */
export function HomeHint({ onDone }: { onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // Die Fußleisten (Assistent, Aufstieg) rücken um die Höhe des Hinweises nach oben – nichts liegt darunter.
  useEffect(() => {
    const el = ref.current;
    const root = document.documentElement;
    if (!el) return undefined;
    const set = () => root.style.setProperty('--lu-hint-h', `${Math.ceil(el.getBoundingClientRect().height) + 8}px`);
    set();
    root.setAttribute('data-lu-hint', '');
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(set);
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      root.removeAttribute('data-lu-hint');
      root.style.removeProperty('--lu-hint-h');
    };
  }, []);
  const how = isIpad() ? 'oben rechts „Teilen“, dann „Zum Home-Bildschirm“' : isIos() ? 'unten „Teilen“, dann „Zum Home-Bildschirm“' : 'im Menü des Browsers „Zum Startbildschirm hinzufügen“';
  return (
    <div ref={ref} className="home-hint lu-home-hint anim-in" role="note">
      <div>
        <strong>Zum Home-Bildschirm hinzufügen</strong>
        <p>Tippe {how} – das Symbol öffnet danach immer direkt deinen Bogen.</p>
      </div>
      <button type="button" className="text-btn" onClick={onDone} aria-label="Hinweis schließen">
        Verstanden
      </button>
    </div>
  );
}

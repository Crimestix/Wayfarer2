/**
 * Spieler-App: einmal den Einladungslink öffnen und den Namen eingeben, danach öffnet jedes Mal (auch vom
 * Startbildschirm) direkt der eigene Bogen. Dazu „Gezeigt“: was der Spielleiter zeigt, samt „Bisher gezeigt“.
 *
 * Aufteilung: session.ts (Zugang, Beitreten, Verbindung), charStore.ts (Figuren und Ausgang in IndexedDB),
 * useTable.ts (Abgleich), screens/ (Join, Table, Sheet, Shown).
 */
import '@fontsource-variable/inter';
import './styles.css';
import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Invite } from '../src/domain/playerSession';
import { Join, PasteInvite } from './screens/Join';
import { Table } from './screens/Table';
import { adoptInvite, forgetInvite, openedInvite, pickInvite, setHomeHint, startInvite } from './session';

function App() {
  const [boot] = useState(startInvite);
  const [invite, setInvite] = useState<Invite | null>(boot.invite);
  // Der andere bekannte Schlüssel desselben Spielers – falls der gewählte nicht (mehr) gilt.
  const fallback = useRef(boot.fallback);
  // Geöffneter Einladungslink, falls das Gerät stattdessen einen gemerkten Spieler nahm, der nicht mehr gilt.
  const codeFallback = useRef(boot.codeFallback);

  // Ein anderer Link im selben Reiter: Es ändert sich nur der Teil hinter „#“, der Browser lädt nicht neu.
  useEffect(() => {
    const opened = () => {
      const next = openedInvite();
      if (!next) return;
      fallback.current = next.fallback;
      codeFallback.current = next.codeFallback;
      setInvite(next.invite);
    };
    window.addEventListener('hashchange', opened);
    return () => window.removeEventListener('hashchange', opened);
  }, []);

  const take = (i: Invite) => setInvite(pickInvite(i));

  if (!invite) return <PasteInvite onInvite={take} />;
  if (invite.kind === 'code') {
    return (
      <Join
        table={invite.table}
        code={invite.code}
        onJoined={(i) => {
          setHomeHint(true);
          take(i);
        }}
      />
    );
  }
  // Ein neuer Zugang (anderer Spieler, neuer Schlüssel) baut alles neu auf.
  return (
    <Table
      key={`${invite.table}/${invite.player}/${invite.key}`}
      invite={invite}
      onRefused={() => {
        const f = fallback.current;
        fallback.current = null;
        if (f) {
          adoptInvite(f);
          setInvite(f);
          return true;
        }
        const code = codeFallback.current;
        codeFallback.current = null;
        if (!code) return false;
        // Der gemerkte Spieler ist vom Tisch: vergessen, damit der Einladungslink zum Beitreten führt.
        forgetInvite();
        adoptInvite(code);
        setInvite(code);
        return true;
      }}
      onInvite={(i) => {
        // Der alte Zugang gilt nicht mehr (gesperrt, Tisch weg): vergessen, sonst käme er beim reinen Einladungslink zurück.
        forgetInvite();
        take(i);
      }}
    />
  );
}

// Ohne Netz öffnet die App trotzdem (letzter Stand aus dem Gerät): ein kleiner Service Worker hält die App selbst bereit.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Ohne Service Worker geht alles wie bisher – nur nicht ohne Netz.
    });
  });
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

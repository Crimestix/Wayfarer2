/**
 * Spieler-App, erster Teil: dem Tisch beitreten und sehen, was der Spielleiter zeigt – dazu „Bisher gezeigt“.
 */
import '@fontsource-variable/inter';
import './styles.css';
import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { parseServerMessage, type ShownItem } from '../src/domain/playerProtocol';
import { closeIsFinal, parseInvite, playerImageUrl, reconnectDelay, socketUrl, type PlayerSession } from '../src/domain/playerSession';

const SESSION_KEY = 'weltwerk.spieler.tisch';
const NAME_KEY = 'weltwerk.spieler.name';
const DEVICE_KEY = 'weltwerk.spieler.geraet';

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ohne Speicher muss man beim nächsten Mal den Link neu öffnen – mehr nicht.
  }
}

function deviceId(): string {
  const known = read<string>(DEVICE_KEY);
  if (known) return known;
  const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  write(DEVICE_KEY, id);
  return id;
}

/** Einladung aus dem Link lesen, merken und den Code aus der Adresszeile nehmen. */
function startSession(): PlayerSession | null {
  const s = parseInvite(location.pathname, location.hash, read<PlayerSession>(SESSION_KEY));
  if (s) {
    write(SESSION_KEY, s);
    if (location.hash || location.pathname !== `/t/${s.table}`) history.replaceState(null, '', `/t/${s.table}`);
  }
  return s;
}

type Status = 'connecting' | 'online' | 'offline' | 'refused';

function useTable(session: PlayerSession, name: string) {
  const [status, setStatus] = useState<Status>('connecting');
  const [refusal, setRefusal] = useState('');
  const [shown, setShown] = useState<ShownItem | null>(null);
  const [past, setPast] = useState<ShownItem[]>([]);

  useEffect(() => {
    let socket: WebSocket | null = null;
    let attempt = 0;
    let timer = 0;
    let ping = 0;
    let stopped = false;

    const open = () => {
      setStatus('connecting');
      const s = new WebSocket(socketUrl(location.origin, session, deviceId(), name));
      socket = s;
      s.onopen = () => {
        attempt = 0;
        setStatus('online');
        ping = window.setInterval(() => s.readyState === WebSocket.OPEN && s.send('ping'), 25_000);
      };
      s.onmessage = (e) => {
        if (typeof e.data !== 'string' || e.data === 'pong') return;
        const m = parseServerMessage(e.data);
        if (!m || m.t === 'players') return;
        setShown((prev) => {
          if (m.shown && m.shown.id !== prev?.id && m.t === 'shown') navigator.vibrate?.(40);
          return m.shown;
        });
        setPast(m.history);
      };
      s.onclose = (e) => {
        window.clearInterval(ping);
        if (stopped) return;
        if (closeIsFinal(e.code)) {
          setStatus('refused');
          setRefusal(e.reason || 'Der Spielleiter hat dieses Gerät vom Tisch genommen.');
          return;
        }
        setStatus('offline');
        timer = window.setTimeout(open, reconnectDelay(attempt++));
      };
    };

    // Ein abgewiesener Link zeigt sich nicht als Schließgrund: vorher kurz nachfragen.
    void fetch(`/api/t/${session.table}/pruefen?k=${encodeURIComponent(session.code)}`).then((r) => {
      if (stopped) return;
      if (r.status === 403) {
        setStatus('refused');
        setRefusal('Der Einladungslink stimmt nicht (mehr). Bitte den Spielleiter um einen neuen.');
      } else if (r.status === 404) {
        setStatus('refused');
        setRefusal('Diesen Tisch gibt es nicht mehr. Bitte den Spielleiter um einen neuen Link.');
      } else open();
    }, open);

    const wake = () => {
      if (document.visibilityState === 'visible' && socket && socket.readyState === WebSocket.CLOSED && !stopped) {
        window.clearTimeout(timer);
        attempt = 0;
        open();
      }
    };
    document.addEventListener('visibilitychange', wake);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', wake);
      window.clearTimeout(timer);
      window.clearInterval(ping);
      socket?.close();
    };
  }, [session, name]);

  return { status, refusal, shown, past };
}

function Picture({ session, item, onClose }: { session: PlayerSession; item: ShownItem; onClose?: () => void }) {
  const [big, setBig] = useState(false);
  return (
    <figure className="picture">
      {item.image ? (
        <img
          className={big ? 'big' : ''}
          src={playerImageUrl(session, item.image)}
          alt={item.title}
          onClick={() => setBig((b) => !b)}
        />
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

function Table({ session, name, onRename }: { session: PlayerSession; name: string; onRename: () => void }) {
  const { status, refusal, shown, past } = useTable(session, name);
  const [looking, setLooking] = useState<ShownItem | null>(null);
  const lastShown = useRef<string | null>(null);

  // Etwas Neues vom Spielleiter geht vor dem Blättern in „Bisher gezeigt“.
  useEffect(() => {
    if (shown && shown.id !== lastShown.current) setLooking(null);
    lastShown.current = shown?.id ?? null;
  }, [shown]);

  if (status === 'refused') {
    return (
      <main className="center">
        <p className="lead">{refusal}</p>
      </main>
    );
  }

  const others = past.filter((p) => p.id !== shown?.id);
  return (
    <div className="table">
      <header className="bar">
        <span className={`dot ${status}`} title={status === 'online' ? 'Verbunden' : 'Verbinde …'} />
        <span className="bar-status">{status === 'online' ? 'Am Tisch' : status === 'offline' ? 'Verbindung weg – versuche es wieder …' : 'Verbinde …'}</span>
        <button type="button" className="text-btn" onClick={onRename} title="Namen ändern">
          {name}
        </button>
      </header>
      <main className="stage">
        {looking ? (
          <Picture session={session} item={looking} onClose={() => setLooking(null)} />
        ) : shown ? (
          <Picture session={session} item={shown} />
        ) : (
          <p className="quiet">Gerade wird nichts gezeigt.</p>
        )}
      </main>
      {others.length > 0 && (
        <section className="past">
          <h2>Bisher gezeigt</h2>
          <div className="grid">
            {others.map((p) => (
              <button key={p.id} type="button" className={`tile${looking?.id === p.id ? ' on' : ''}`} onClick={() => setLooking(p)}>
                {p.image ? <img loading="lazy" src={playerImageUrl(session, p.image)} alt="" /> : <span className="tile-empty" />}
                <span>{p.title}</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function NameForm({ initial, onDone }: { initial: string; onDone: (name: string) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <main className="center">
      <form
        className="name-form"
        onSubmit={(e) => {
          e.preventDefault();
          const v = value.trim();
          if (v) onDone(v.slice(0, 40));
        }}
      >
        <h1>Weltwerk</h1>
        <label htmlFor="name">Wie soll der Spielleiter dich sehen?</label>
        <input id="name" autoFocus autoComplete="nickname" placeholder="Dein Name oder deine Figur" value={value} onChange={(e) => setValue(e.target.value)} />
        <button type="submit" className="main-btn" disabled={value.trim() === ''}>
          An den Tisch
        </button>
      </form>
    </main>
  );
}

function App() {
  const [session] = useState(startSession);
  const [name, setName] = useState<string | null>(() => read<string>(NAME_KEY));
  const [renaming, setRenaming] = useState(false);

  if (!session) {
    return (
      <main className="center">
        <h1>Weltwerk</h1>
        <p className="lead">Öffne den Einladungslink deines Spielleiters, um an den Tisch zu kommen.</p>
      </main>
    );
  }
  if (!name || renaming) {
    return (
      <NameForm
        initial={name ?? ''}
        onDone={(n) => {
          write(NAME_KEY, n);
          setName(n);
          setRenaming(false);
        }}
      />
    );
  }
  return <Table session={session} name={name} onRename={() => setRenaming(true)} />;
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

/**
 * Spieler-App: Einladungslink lesen und Adressen beim Dienst bilden. Rein, ohne Browser – die App (spieler/) ruft das.
 */
import { CLOSE_DISSOLVED, CLOSE_REMOVED, isToken } from './playerProtocol';

export interface PlayerSession {
  table: string;
  code: string;
}

/** Liest `/t/<tisch>#<code>`. Fehlt der Code, gilt ein früher gemerkter für denselben Tisch. */
export function parseInvite(pathname: string, hash: string, remembered: PlayerSession | null): PlayerSession | null {
  const m = /^\/t\/([A-Za-z0-9_-]+)\/?$/.exec(pathname);
  const code = hash.replace(/^#/, '').trim();
  if (m && isToken(m[1])) {
    if (isToken(code, 6, 40)) return { table: m[1], code };
    if (remembered?.table === m[1]) return remembered;
    return null;
  }
  return remembered;
}

export function socketUrl(origin: string, s: PlayerSession, device: string, name: string): string {
  const ws = origin.replace(/^http/, 'ws');
  const q = new URLSearchParams({ rolle: 'spieler', k: s.code, geraet: device, name });
  return `${ws}/api/t/${s.table}/ws?${q.toString()}`;
}

export function playerImageUrl(s: PlayerSession, hash: string): string {
  return `/api/t/${s.table}/bild/${hash}?k=${encodeURIComponent(s.code)}`;
}

/** Wartezeit vor dem nächsten Verbindungsversuch: 1 s, 2 s, 4 s … höchstens 20 s. */
export function reconnectDelay(attempt: number): number {
  return Math.min(20_000, 1000 * 2 ** Math.max(0, attempt));
}

/** Ein eingefügter Einladungslink (ganze Adresse, wie der Spielleiter sie schickt). */
export function parseInviteLink(text: string): PlayerSession | null {
  try {
    const u = new URL(text.trim());
    return parseInvite(u.pathname, u.hash, null);
  } catch {
    return null;
  }
}

/** Schließgründe des Dienstes, bei denen ein neuer Versuch nichts bringt – mit dem Satz für den Spieler. */
export function finalCloseText(code: number): string | null {
  if (code === CLOSE_REMOVED) return 'Der Spielleiter hat die Verbindung getrennt oder einen neuen Einladungslink verschickt.';
  if (code === CLOSE_DISSOLVED) return 'Diesen Tisch gibt es nicht mehr. Bitte den Spielleiter um einen neuen Link.';
  return null;
}

/** Ohne Antwort auf „ping“ nach so langer Zeit gilt eine Verbindung als tot (Sperrbildschirm, Funkloch). */
export const SILENCE_MS = 45_000;

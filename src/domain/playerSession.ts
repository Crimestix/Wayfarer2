/**
 * Spieler-App: Einladungslink lesen und Adressen beim Dienst bilden. Rein, ohne Browser – die App (spieler/) ruft das.
 */
import { isToken } from './playerProtocol';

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

/** Schließgründe des Dienstes, bei denen ein neuer Versuch nichts bringt. */
export function closeIsFinal(code: number): boolean {
  return code === 4003 || code === 1008;
}

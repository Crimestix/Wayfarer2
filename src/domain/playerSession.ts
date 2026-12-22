/**
 * Spieler-App: Einladungslink lesen und Adressen beim Dienst bilden. Rein, ohne Browser – die App (spieler/) ruft das.
 */
import { CLOSE_DISSOLVED, CLOSE_REMOVED, isJoinAttempt, isToken, type JoinReply } from './playerProtocol';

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

/** So lange auf eine Bestätigung des Dienstes warten, bevor der Ausgang noch einmal hinausgeht: 5 s, 10 s … höchstens 30 s. */
export function resendDelay(attempt: number): number {
  return Math.min(30_000, 5000 * 2 ** Math.max(0, attempt));
}

/** Nächster Versuch, das Regelwerk zu laden: 4 s, 8 s … höchstens 2 Minuten. */
export function rulesRetryDelay(attempt: number): number {
  return Math.min(120_000, 4000 * 2 ** Math.max(0, attempt));
}

/** Frist für kurze Anfragen und für den Aufbau der Live-Verbindung (Funkloch: es kommt gar keine Antwort). */
export const CHECK_MS = 8_000;
export const OPEN_MS = 10_000;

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

// ---------------------------------------------------------------- Persönlicher Link (Spieler mit eigenem Schlüssel)

/**
 * Was ein Link enthält: der Einladungscode (`/t/<tisch>#<code>`, zum Beitreten und für „Zeigen“) oder der persönliche
 * Zugang eines Spielers (`/t/<tisch>#p.<spieler>.<schlüssel>`).
 */
export type Invite = { kind: 'code'; table: string; code: string } | { kind: 'player'; table: string; player: string; key: string };

/** Teil hinter „#“ lesen: `p.<spieler>.<schlüssel>` oder ein Code. Kaputtes ergibt null. */
function readHash(table: string, hash: string): Invite | null {
  const h = hash.replace(/^#/, '').trim();
  if (h.startsWith('p.')) {
    const [, player, key, ...rest] = h.split('.');
    return rest.length === 0 && isToken(player, 6, 40) && isToken(key, 20, 80) ? { kind: 'player', table, player, key } : null;
  }
  return isToken(h, 6, 40) ? { kind: 'code', table, code: h } : null;
}

/**
 * Liest `/t/<tisch>#<code>` oder `/t/<tisch>#p.<spieler>.<schlüssel>`. Ohne (brauchbaren) Teil hinter „#“ gilt ein
 * gemerkter Zugang für denselben Tisch; ohne `/t/<tisch>` der gemerkte. Kaputtes ergibt null.
 */
export function readInvite(pathname: string, hash: string, remembered: Invite | null): Invite | null {
  const m = /^\/t\/([A-Za-z0-9_-]+)\/?$/.exec(pathname);
  if (m && isToken(m[1])) {
    const found = readHash(m[1], hash);
    if (found) return found;
    return remembered?.table === m[1] ? remembered : null;
  }
  return remembered;
}

/** Ein eingefügter Link (Einladungslink oder persönlicher Link). */
export function readInviteLink(text: string): Invite | null {
  try {
    const u = new URL(text.trim());
    return readInvite(u.pathname, u.hash, null);
  } catch {
    return null;
  }
}

/**
 * Welcher Zugang gilt: Ein reiner Einladungslink auf einem Gerät, das für denselben Tisch schon einen Spieler kennt,
 * nimmt diesen Spieler (es entsteht kein zweiter). Sonst gilt der Link, ohne Link der gemerkte Zugang.
 */
export function chooseInvite(fromLink: Invite | null, remembered: Invite | null): Invite | null {
  if (fromLink?.kind === 'code' && remembered?.kind === 'player' && remembered.table === fromLink.table) return remembered;
  return fromLink ?? remembered;
}

/**
 * Zugang beim Öffnen der App. Ein Symbol auf dem Startbildschirm öffnet immer die Adresse, unter der es angelegt wurde –
 * nach „Neuer persönlicher Link“ also mit dem alten Schlüssel. Darum gilt für denselben Spieler am selben Tisch der
 * gemerkte Zugang (er ist der zuletzt benutzte); `fallback` ist der andere, der versucht wird, wenn der erste nicht
 * (mehr) gilt. Sonst wie `chooseInvite`.
 */
export function chooseStartInvite(fromLink: Invite | null, remembered: Invite | null): { invite: Invite | null; fallback: PlayerInvite | null } {
  if (fromLink?.kind === 'player' && remembered?.kind === 'player' && fromLink.table === remembered.table && fromLink.player === remembered.player) {
    return { invite: remembered, fallback: remembered.key !== fromLink.key ? fromLink : null };
  }
  const invite = chooseInvite(fromLink, remembered);
  const other = invite === fromLink ? remembered : fromLink;
  const fallback = other?.kind === 'player' && invite?.kind === 'player' && other.table === invite.table && other.player === invite.player && other.key !== invite.key ? other : null;
  return { invite, fallback };
}

type PlayerInvite = Extract<Invite, { kind: 'player' }>;

/**
 * In der offenen App wurde ein anderer Link geöffnet (nur der Teil hinter „#“ ändert sich, der Browser lädt nicht neu).
 * Anders als beim Start gilt ein persönlicher Link hier immer – er wurde gerade ausdrücklich geöffnet; der bisherige
 * Schlüssel desselben Spielers bleibt als Rückfall. Ein Einladungslink nimmt wie immer den bekannten Spieler.
 */
export function chooseOpenedInvite(opened: Invite, remembered: Invite | null): { invite: Invite; fallback: PlayerInvite | null; codeFallback: Extract<Invite, { kind: 'code' }> | null } {
  const invite = chooseInvite(opened, remembered) ?? opened;
  const same = invite.kind === 'player' && remembered?.kind === 'player' && remembered.table === invite.table && remembered.player === invite.player;
  return { invite, fallback: same && remembered.key !== invite.key ? remembered : null, codeFallback: codeFallbackOf(opened, invite) };
}

/**
 * Ein Einladungslink wurde geöffnet, das Gerät nahm aber den gemerkten Spieler desselben Tisches (chooseInvite). Gilt
 * dieser nicht mehr (vom Tisch genommen, gesperrt), soll der Einladungslink zum Beitreten führen statt in die Sackgasse
 * „Dein persönlicher Link gilt nicht mehr“. Liefert den Einladungslink, auf den dann zurückgegriffen wird.
 */
export function codeFallbackOf(fromLink: Invite | null, chosen: Invite | null): Extract<Invite, { kind: 'code' }> | null {
  if (fromLink?.kind !== 'code' || chosen?.kind !== 'player') return null;
  return fromLink.table === chosen.table ? fromLink : null;
}

/**
 * Hinweis „Zum Home-Bildschirm hinzufügen“ zeigen? Wenn ein persönlicher Link geöffnet oder eingefügt wurde, den dieses
 * Gerät noch nicht kannte (neues Gerät, gelöschtes Symbol, neuer Schlüssel) – und die App nicht schon vom
 * Startbildschirm läuft.
 */
export function wantsHomeHint(opened: Invite | null, remembered: Invite | null, standalone: boolean): boolean {
  if (standalone || opened?.kind !== 'player') return false;
  return !(remembered?.kind === 'player' && remembered.table === opened.table && remembered.player === opened.player && remembered.key === opened.key);
}

/**
 * Name des Geräts für „Spieler am Tisch“: „iPhone · Startbildschirm“, „iPad · Browser“, „Android · Browser“ … – damit
 * der Spielleiter zwei Geräte eines Spielers unterscheiden kann (Safari und Startbildschirm zählen getrennt).
 */
export function deviceLabel(ua: string, opts: { touchMac: boolean; standalone: boolean }): string {
  const kind = /iPad/.test(ua) || opts.touchMac ? 'iPad' : /iPhone|iPod/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Gerät';
  return `${kind} · ${opts.standalone ? 'Startbildschirm' : 'Browser'}`;
}

/** Adresse eines Zugangs in der App – so steht sie nach replaceState in der Adresszeile (und auf dem Startbildschirm). */
export function invitePath(i: Invite): string {
  return i.kind === 'player' ? `/t/${i.table}#p.${i.player}.${i.key}` : `/t/${i.table}#${i.code}`;
}

/** Der Zugang als altes PlayerSession (nur mit Code) – für „Zeigen“ über den Einladungscode. */
export const sessionOf = (i: Invite): PlayerSession | null => (i.kind === 'code' ? { table: i.table, code: i.code } : null);

/** Gemerkter Zugang aus dem Speicher des Geräts (auch das alte Format {table, code}). */
export function reviveInvite(raw: unknown): Invite | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const table = r['table'];
  if (!isToken(table as string | null | undefined)) return null;
  const t = table as string;
  if (r['kind'] === 'player') {
    return isToken(r['player'] as string | null | undefined, 6, 40) && isToken(r['key'] as string | null | undefined, 20, 80)
      ? { kind: 'player', table: t, player: r['player'] as string, key: r['key'] as string }
      : null;
  }
  return isToken(r['code'] as string | null | undefined, 6, 40) ? { kind: 'code', table: t, code: r['code'] as string } : null;
}

/** Beitreten: `POST /api/t/<tisch>/beitreten` mit {code, name, versuch} (siehe joinBody). */
export function joinUrl(origin: string, table: string): string {
  return `${origin}/api/t/${table}/beitreten`;
}

/**
 * `attempt`: zufälliges Geheimnis dieses Beitritts. Ging die Antwort verloren, ergibt dieselbe Kennung beim zweiten Mal
 * denselben Spieler. Ältere Dienste überlesen sie.
 */
export function joinBody(code: string, name: string, attempt?: string): string {
  return JSON.stringify(attempt ? { code, name, versuch: attempt } : { code, name });
}

/** Ein angefangener Beitritt gilt so lange als derselbe; danach sitzt vielleicht jemand anderes am Gerät. */
export const JOIN_ATTEMPT_MS = 60 * 60 * 1000;

/** Gemerkte Kennung eines angefangenen Beitritts zu diesem Tisch; null = keine (oder zu alt). */
export function reviveJoinAttempt(raw: unknown, table: string, now: number): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = r['id'];
  const at = r['at'];
  if (r['table'] !== table || typeof id !== 'string' || !isJoinAttempt(id) || typeof at !== 'number') return null;
  return now - at >= 0 && now - at < JOIN_ATTEMPT_MS ? id : null;
}

/** Antwort auf „beitreten“ lesen; Unbrauchbares ergibt null. */
export function parseJoinReply(raw: unknown): JoinReply | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const player = r['player'];
  const key = r['key'];
  if (!isToken(player as string | null | undefined, 6, 40) || !isToken(key as string | null | undefined, 20, 80)) return null;
  return { player: player as string, key: key as string, name: typeof r['name'] === 'string' ? r['name'] : '' };
}

/** Live-Verbindung eines Spielers mit persönlichem Schlüssel: `?rolle=spieler&p=&s=&geraet=`. */
export function playerSocketUrl(origin: string, i: Extract<Invite, { kind: 'player' }>, device: string, label = ''): string {
  const ws = origin.replace(/^http/, 'ws');
  const q = new URLSearchParams({ rolle: 'spieler', p: i.player, s: i.key, geraet: device });
  if (label) q.set('name', label);
  return `${ws}/api/t/${i.table}/ws?${q.toString()}`;
}

/** Live-Verbindung für jeden Zugang: persönlich mit p/s, sonst wie bisher mit dem Code. */
export function inviteSocketUrl(origin: string, i: Invite, device: string, name: string): string {
  return i.kind === 'player' ? playerSocketUrl(origin, i, device) : socketUrl(origin, { table: i.table, code: i.code }, device, name);
}

/** Bildadresse für jeden Zugang. */
export function inviteImageUrl(i: Invite, hash: string): string {
  if (i.kind === 'code') return playerImageUrl({ table: i.table, code: i.code }, hash);
  return `/api/t/${i.table}/bild/${hash}?p=${encodeURIComponent(i.player)}&s=${encodeURIComponent(i.key)}`;
}

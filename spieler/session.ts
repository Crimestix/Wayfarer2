/**
 * Spieler-App: Zugang (Einladungslink, persönlicher Link), Gerät, Beitreten, Bilder hochladen und die Live-Verbindung
 * zum Tisch. Die Regeln für Links und Adressen stehen rein in domain/playerSession; hier nur der Browser.
 */
import { fitWithin } from '../src/domain/playerShare';
import { IMAGE_LIMIT, parseServerMessage, PLAYER_NAME_MAX, type ClientMessage, type ServerMessage } from '../src/domain/playerProtocol';
import {
  CHECK_MS,
  chooseInvite,
  chooseOpenedInvite,
  chooseStartInvite,
  codeFallbackOf,
  deviceLabel,
  finalCloseText,
  invitePath,
  joinBody,
  joinUrl,
  OPEN_MS,
  parseJoinReply,
  playerSocketUrl,
  readInvite,
  reconnectDelay,
  reviveInvite,
  reviveJoinAttempt,
  SILENCE_MS,
  wantsHomeHint,
  type Invite,
} from '../src/domain/playerSession';
import { CLOSE_DISSOLVED, CLOSE_REMOVED } from '../src/domain/playerProtocol';

/** Zugang eines Spielers mit eigenem Schlüssel. */
export type PlayerInvite = Extract<Invite, { kind: 'player' }>;

const INVITE_KEY = 'weltwerk.spieler.tisch';
const NAME_KEY = 'weltwerk.spieler.name';
const DEVICE_KEY = 'weltwerk.spieler.geraet';
const HINT_KEY = 'weltwerk.spieler.homeHinweis';
/** Angefangener Beitritt (Tisch, Geheimnis, Zeit) – bis er geklappt hat. */
const JOIN_KEY = 'weltwerk.spieler.beitritt';
/** Einmal weggetippt: der Hinweis „Zum Home-Bildschirm“ kommt auf diesem Gerät nicht wieder. */
const HINT_GONE_KEY = 'weltwerk.spieler.homeHinweisWeg';

export function readStored<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ohne Speicher muss man beim nächsten Mal den Link neu öffnen – mehr nicht.
  }
}

const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** Zufällige Kennung aus Kleinbuchstaben und Ziffern (für Figuren und Gegenstände). */
export function randomToken(length = 16): string {
  return hex(crypto.getRandomValues(new Uint8Array(Math.ceil(length / 2)))).slice(0, length);
}

/** fetch mit Frist: Im Funkloch kommt sonst weder Antwort noch Fehler. */
export async function fetchWithin(ms: number, url: string, init: RequestInit = {}): Promise<Response> {
  const stop = new AbortController();
  // Bewusst nicht gelöscht: Die Frist gilt auch für den Inhalt; nach dem Ende ist das Abbrechen wirkungslos.
  window.setTimeout(() => stop.abort(), ms);
  return fetch(url, { ...init, signal: stop.signal });
}

let device: string | null = null;

/** Kennung dieses Geräts: einmal erzeugt, gemerkt und für jeden Verbindungsversuch dieselbe. */
export function deviceId(): string {
  if (device) return device;
  const known = readStored<string>(DEVICE_KEY);
  device = typeof known === 'string' && known !== '' ? known : randomToken(24);
  if (device !== known) writeStored(DEVICE_KEY, device);
  return device;
}

export const rememberedName = (): string => {
  const n = readStored<string>(NAME_KEY);
  return typeof n === 'string' ? n : '';
};

/**
 * Zugang aus der Adresse und dem Gemerkten wählen und merken. Ein reiner Einladungslink auf einem Gerät, das am selben
 * Tisch schon einen Spieler kennt, nimmt diesen (kein zweiter Spieler). Ein persönlicher Zugang steht danach immer in
 * der Adresse: Auf dem iPhone kennt eine App auf dem Startbildschirm nur die Adresse, unter der sie angelegt wurde –
 * darum `fallback`: gilt der gewählte Schlüssel nicht (mehr), versucht die App den anderen (siehe chooseStartInvite).
 */
export function startInvite(): { invite: Invite | null; fallback: PlayerInvite | null; codeFallback: Extract<Invite, { kind: 'code' }> | null } {
  const remembered = reviveInvite(readStored<unknown>(INVITE_KEY));
  const fromLink = readInvite(location.pathname, location.hash, null);
  const chosen = chooseStartInvite(fromLink, remembered);
  if (wantsHomeHint(fromLink, remembered, isStandalone())) setHomeHint(true);
  if (chosen.invite) adoptInvite(chosen.invite);
  return { ...chosen, codeFallback: codeFallbackOf(fromLink, chosen.invite) };
}

/** Ein eingefügter oder neuer Zugang: wie beim Öffnen gewählt (bekannter Spieler geht vor), gemerkt, in der Adresse. */
export function pickInvite(i: Invite): Invite {
  const remembered = reviveInvite(readStored<unknown>(INVITE_KEY));
  const chosen = chooseInvite(i, remembered) ?? i;
  if (wantsHomeHint(i, remembered, isStandalone())) setHomeHint(true);
  adoptInvite(chosen);
  return chosen;
}

/** In der offenen App ist ein anderer Link aufgegangen (nur der Teil hinter „#“ neu); null = nichts Brauchbares. */
export function openedInvite(): ReturnType<typeof chooseOpenedInvite> | null {
  const opened = readInvite(location.pathname, location.hash, null);
  if (!opened) return null;
  const remembered = reviveInvite(readStored<unknown>(INVITE_KEY));
  const chosen = chooseOpenedInvite(opened, remembered);
  if (wantsHomeHint(opened, remembered, isStandalone())) setHomeHint(true);
  adoptInvite(chosen.invite);
  return chosen;
}

/** Zugang merken und in die Adresse schreiben (ohne neuen Eintrag im Verlauf). */
export function adoptInvite(i: Invite): void {
  // Ein reiner Code überschreibt nie einen gemerkten Spieler – den braucht das Gerät, um ihn wiederzuerkennen.
  const remembered = reviveInvite(readStored<unknown>(INVITE_KEY));
  if (i.kind === 'player' || remembered?.kind !== 'player') writeStored(INVITE_KEY, i);
  const want = invitePath(i);
  if (`${location.pathname}${location.hash}` !== want) history.replaceState(null, '', want);
}

/** Den gemerkten Zugang vergessen (gesperrt, Tisch weg) – danach hilft nur ein neuer Link vom Spielleiter. */
export function forgetInvite(): void {
  writeStored(INVITE_KEY, null);
}

// ---------------------------------------------------------------- Hinweis „Zum Home-Bildschirm“

/** Läuft die App schon vom Startbildschirm? Dann braucht es den Hinweis nicht. */
export function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true;
}

const homeHintGone = (): boolean => readStored<boolean>(HINT_GONE_KEY) === true;
export const homeHintPending = (): boolean => readStored<boolean>(HINT_KEY) === true && !homeHintGone() && !isStandalone();
export const setHomeHint = (on: boolean): void => writeStored(HINT_KEY, on && !homeHintGone() ? true : null);
/** Weggetippt: nicht mehr zeigen (auch nicht nach einem neuen Link). */
export function dismissHomeHint(): void {
  writeStored(HINT_KEY, null);
  writeStored(HINT_GONE_KEY, true);
}

/** iPad, das sich als Mac ausgibt (Safari auf dem iPad meldet „Macintosh“). */
const touchMac = (): boolean => navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;

export function isIos(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || touchMac();
}

export function isIpad(): boolean {
  return /iPad/.test(navigator.userAgent) || touchMac();
}

/** Name dieses Geräts für den Spielleiter („iPhone · Startbildschirm“). */
export const thisDeviceLabel = (): string => deviceLabel(navigator.userAgent, { touchMac: touchMac(), standalone: isStandalone() });

// ---------------------------------------------------------------- Beitreten

export type JoinResult = { ok: PlayerInvite } | { error: string };

/** Mit Einladungscode und Name beitreten: der Dienst gibt einen persönlichen Schlüssel zurück. */
export async function join(table: string, code: string, rawName: string): Promise<JoinResult> {
  const name = rawName.trim().slice(0, PLAYER_NAME_MAX);
  writeStored(NAME_KEY, name);
  // Dieselbe Kennung bei jedem Versuch, auch nach Neuladen: So entsteht kein zweiter Spieler, wenn nur die Antwort fehlte.
  const attempt = reviveJoinAttempt(readStored<unknown>(JOIN_KEY), table, Date.now()) ?? randomToken(48);
  writeStored(JOIN_KEY, { table, id: attempt, at: Date.now() });
  let r: Response;
  try {
    r = await fetchWithin(15_000, joinUrl(location.origin, table), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: joinBody(code, name, attempt) });
  } catch {
    return { error: 'Keine Verbindung zum Tisch. Ist das Internet da? Dann bitte noch einmal versuchen.' };
  }
  const body = (await r.json().catch(() => null)) as unknown;
  if (r.ok) {
    const reply = parseJoinReply(body);
    if (reply) {
      writeStored(JOIN_KEY, null);
      return { ok: { kind: 'player', table, player: reply.player, key: reply.key } };
    }
    return { error: 'Der Tisch hat unverständlich geantwortet. Bitte später noch einmal versuchen.' };
  }
  const said = body && typeof body === 'object' && typeof (body as Record<string, unknown>)['fehler'] === 'string' ? ((body as Record<string, unknown>)['fehler'] as string) : '';
  if (r.status === 403) return { error: 'Der Einladungslink stimmt nicht (mehr). Bitte den Spielleiter um einen neuen.' };
  if (r.status === 404) return { error: 'Diesen Tisch gibt es nicht mehr. Bitte den Spielleiter um einen neuen Link.' };
  if (r.status === 429) return { error: 'Gerade zu viele Versuche. Bitte einen Moment warten und noch einmal.' };
  return { error: said || 'Das Beitreten hat nicht geklappt. Bitte noch einmal versuchen.' };
}

// ---------------------------------------------------------------- Prüfen und Bilder

const credentials = (i: PlayerInvite): string => `p=${encodeURIComponent(i.player)}&s=${encodeURIComponent(i.key)}`;

/** Gilt der persönliche Link? 'ok', 'refused' (403), 'gone' (404) oder 'unknown' (kein Netz, sonstiges). */
export async function checkInvite(i: PlayerInvite): Promise<'ok' | 'refused' | 'gone' | 'unknown'> {
  try {
    const r = await fetchWithin(CHECK_MS, `/api/t/${i.table}/pruefen?${credentials(i)}`);
    if (r.status === 403) return 'refused';
    if (r.status === 404) return 'gone';
    return r.ok ? 'ok' : 'unknown';
  } catch {
    return 'unknown';
  }
}

export const REFUSED_TEXT =
  'Dein persönlicher Link gilt nicht mehr. Bitte den Spielleiter um einen neuen – er findet ihn in Weltwerk unter „Spieler am Tisch“. Füge ihn dann hier ein; danach öffnet auch das Symbol auf dem Startbildschirm wieder deinen Bogen.';
export const GONE_TEXT = 'Diesen Tisch gibt es nicht mehr. Bitte den Spielleiter um einen neuen Link.';

async function sha256(data: ArrayBuffer): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', data)));
}

/** Bild verkleinern (höchstens 1600 Pixel) und als JPEG fassen. */
async function prepareImage(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new Error('Das Bild ließ sich nicht lesen.');
    }
    const size = fitWithin(img.naturalWidth || 1200, img.naturalHeight || 1200);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('Das Bild ließ sich nicht vorbereiten.');
    g.fillStyle = '#16171a';
    g.fillRect(0, 0, size.width, size.height);
    g.drawImage(img, 0, 0, size.width, size.height);
    for (const quality of [0.86, 0.72, 0.6]) {
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality));
      if (blob && blob.size <= Math.min(IMAGE_LIMIT, 1_500_000)) return blob;
    }
    throw new Error('Das Bild ist zu groß.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Bild der Figur hochladen; liefert die Prüfsumme oder eine Meldung. */
export async function uploadImage(i: PlayerInvite, file: File): Promise<{ hash: string } | { error: string }> {
  let blob: Blob;
  try {
    blob = await prepareImage(file);
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Das Bild ließ sich nicht vorbereiten.' };
  }
  const data = await blob.arrayBuffer();
  const hash = await sha256(data);
  try {
    const r = await fetch(`/api/t/${i.table}/bild/${hash}?${credentials(i)}`, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: data });
    if (r.ok) return { hash };
    const body = (await r.json().catch(() => null)) as Record<string, unknown> | null;
    const said = typeof body?.['fehler'] === 'string' ? body['fehler'] : '';
    return { error: r.status === 403 ? 'Der Tisch nimmt gerade keine Bilder von Spielern an.' : said || 'Das Bild konnte nicht hochgeladen werden.' };
  } catch {
    return { error: 'Ohne Netz lässt sich kein Bild hochladen. Später noch einmal versuchen.' };
  }
}

/** Eine Datei wählen lassen (Bild); null = abgebrochen. */
export function pickImageFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

// ---------------------------------------------------------------- Live-Verbindung

export type LinkStatus = 'connecting' | 'online' | 'offline' | 'refused';

export interface LinkEvents {
  status: (s: LinkStatus, refusal?: string) => void;
  message: (m: ServerMessage) => void;
}

/**
 * Die Verbindung eines Spielers zum Tisch: verbindet neu (wachsende Pausen), erkennt tote Verbindungen (ping) und
 * wacht nach dem Sperrbildschirm wieder auf. Ein Schließgrund „getrennt“ ist nur endgültig, wenn auch das Prüfen den
 * persönlichen Link ablehnt – „Neuer Einladungslink“ trennt die Geräte, der persönliche Link gilt aber weiter. Kommt
 * eine Verbindung gar nicht erst zustande, sagt der Browser nicht, warum: auch dann wird der Link geprüft.
 */
export class TableLink {
  private socket: WebSocket | null = null;
  private attempt = 0;
  private timer = 0;
  private ping = 0;
  /** Frist für den Aufbau einer Verbindung. */
  private opening = 0;
  /** Zählt jeden neuen Anlauf – eine Prüfung aus einem älteren gilt nicht mehr. */
  private turn = 0;
  private lastPong = 0;
  private stopped = false;

  constructor(
    private readonly invite: PlayerInvite,
    private readonly on: LinkEvents,
  ) {}

  start(): void {
    this.on.status('connecting');
    this.check(this.open);
    document.addEventListener('visibilitychange', this.wake);
    window.addEventListener('online', this.wake);
  }

  stop(): void {
    this.stopped = true;
    document.removeEventListener('visibilitychange', this.wake);
    window.removeEventListener('online', this.wake);
    window.clearTimeout(this.timer);
    window.clearTimeout(this.opening);
    window.clearInterval(this.ping);
    const s = this.socket;
    this.socket = null;
    if (s) {
      s.onclose = null;
      s.close();
    }
  }

  get online(): boolean {
    return this.socket?.readyState === WebSocket.OPEN;
  }

  /** Senden, wenn verbunden; sonst false (der Ausgang wartet dann aufs Wiederverbinden). */
  send(m: ClientMessage): boolean {
    const s = this.socket;
    if (!s || s.readyState !== WebSocket.OPEN) return false;
    try {
      s.send(JSON.stringify(m));
      return true;
    } catch {
      return false;
    }
  }

  private refuse(text: string): void {
    this.stop();
    this.on.status('refused', text);
  }

  /** Den persönlichen Link prüfen: abgelehnt oder Tisch weg → Schluss, sonst `next`. */
  private check(next: () => void): void {
    const turn = ++this.turn;
    void checkInvite(this.invite).then((r) => {
      if (this.stopped || turn !== this.turn) return;
      if (r === 'refused') this.refuse(REFUSED_TEXT);
      else if (r === 'gone') this.refuse(GONE_TEXT);
      else next();
    });
  }

  private later = (): void => {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(this.open, reconnectDelay(this.attempt++));
  };

  private open = (): void => {
    if (this.stopped) return;
    this.turn++;
    this.on.status('connecting');
    let s: WebSocket;
    try {
      s = new WebSocket(playerSocketUrl(location.origin, this.invite, deviceId(), thisDeviceLabel()));
    } catch {
      this.later();
      return;
    }
    this.socket = s;
    let opened = false;
    window.clearTimeout(this.opening);
    this.opening = window.setTimeout(() => this.closed(s, 0, false), OPEN_MS);
    s.onopen = () => {
      opened = true;
      window.clearTimeout(this.opening);
      this.attempt = 0;
      this.lastPong = Date.now();
      this.on.status('online');
      window.clearInterval(this.ping);
      this.ping = window.setInterval(() => {
        // Keine Antwort mehr (Sperrbildschirm, Funkloch): tot – neu verbinden.
        if (Date.now() - this.lastPong > SILENCE_MS) {
          this.restart();
          return;
        }
        if (s.readyState === WebSocket.OPEN) s.send('ping');
      }, 15_000);
    };
    s.onmessage = (e) => {
      this.lastPong = Date.now();
      if (typeof e.data !== 'string' || e.data === 'pong') return;
      const m = parseServerMessage(e.data);
      if (!m) return;
      if (m.t === 'bye') {
        if (finalCloseText(m.code)) this.closed(s, m.code, true);
        return;
      }
      this.on.message(m);
    };
    s.onclose = (e) => {
      if (this.socket !== s) return;
      this.closed(s, e.code, opened);
    };
  };

  /** Verbindung zu: endgültig (Tisch weg, Link gesperrt) oder später noch einmal. */
  private closed(s: WebSocket, code: number, opened: boolean): void {
    if (this.stopped || this.socket !== s) return;
    window.clearInterval(this.ping);
    window.clearTimeout(this.opening);
    this.socket = null;
    s.onclose = null;
    s.close();
    if (code === CLOSE_DISSOLVED) {
      this.refuse(GONE_TEXT);
      return;
    }
    this.on.status('offline');
    if (code === CLOSE_REMOVED || !opened) this.check(this.later);
    else this.later();
  }

  private restart(): void {
    window.clearTimeout(this.timer);
    window.clearTimeout(this.opening);
    window.clearInterval(this.ping);
    const old = this.socket;
    this.socket = null;
    if (old) {
      old.onclose = null;
      old.close();
    }
    this.attempt = 0;
    this.open();
  }

  private wake = (): void => {
    if (document.visibilityState !== 'visible' || this.stopped) return;
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN || Date.now() - this.lastPong > SILENCE_MS) this.restart();
  };
}

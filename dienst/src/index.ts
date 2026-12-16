/**
 * Dienst für die Spieler-App.
 *
 * - `POST /api/tische` legt einen Tisch an und gibt Kennung, Schlüssel des Spielleiters und Beitrittscode zurück.
 *   Gespeichert werden nur Prüfsummen von Schlüssel und Code. Je Internetanschluss höchstens wenige Tische pro Minute.
 * - `/api/t/<tisch>/…` geht an den Tisch (ein Durable Object):
 *   - `ws` – Live-Verbindung. Spielleiter: `rolle=sl&k=<Schlüssel>`; Spieler: `rolle=spieler&k=<Code>&geraet=…&name=…`.
 *   - `zeigen` (POST, Spielleiter) – Titel und Bild auf alle Geräte; `ausblenden`, `verlauf-leeren` ebenso.
 *   - `geraet-trennen`, `neuer-code`, `aufloesen` (POST, Spielleiter) – Gerät trennen, Einladungscode erneuern (alle
 *     Spieler müssen neu beitreten), Tisch mit allem löschen.
 *   - `bild/<prüfsumme>` – PUT/HEAD für den Spielleiter, GET für Spieler (`?k=<Code>`).
 *   - `pruefen` – stimmt Schlüssel oder Code? (200 mit Rolle, 403, oder 404 wenn es den Tisch nicht gibt)
 * - Alles andere ist die Spieler-App selbst (Ordner public).
 *
 * Schutz der kostenlosen Stufe: Ein Tisch ohne Anlage schreibt nie etwas; Bilder und Geräte sind je Tisch begrenzt;
 * ein Tisch, den 60 Tage niemand benutzt, löscht sich selbst.
 */
import { DurableObject } from 'cloudflare:workers';
import {
  CLOSE_DISSOLVED,
  CLOSE_REMOVED,
  DEVICE_LIMIT,
  IMAGE_COUNT_LIMIT,
  IMAGE_LIMIT,
  isImageHash,
  isToken,
  pushHistory,
  type NewCode,
  type NewTable,
  type PlayerDevice,
  type ServerMessage,
  type ShownItem,
} from '../../src/domain/playerProtocol';

interface Env {
  TISCH: DurableObjectNamespace<Tisch>;
  ASSETS: Fetcher;
  ANLEGEN: RateLimit;
}

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};

function reply(body: BodyInit | null, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { ...CORS, 'Referrer-Policy': 'no-referrer', ...headers } });
}

function json(value: unknown, status = 200): Response {
  return reply(JSON.stringify(value), status, { 'Content-Type': 'application/json; charset=utf-8' });
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
/** Größtes Vielfaches der Alphabetlänge unter 256 – darüber wird neu gezogen, damit jedes Zeichen gleich oft kommt. */
const FAIR = 256 - (256 % ALPHABET.length);

function token(length: number): string {
  let out = '';
  while (out.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (b < FAIR && out.length < length) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return out;
}

async function sha256(data: string | ArrayBuffer): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (request.method === 'OPTIONS') return reply(null, 204);

    if (url.pathname === '/api/tische' && request.method === 'POST') {
      const ip = request.headers.get('CF-Connecting-IP') ?? 'unbekannt';
      const { success } = await env.ANLEGEN.limit({ key: ip });
      if (!success) return json({ fehler: 'Zu viele neue Tische auf einmal. Bitte in einer Minute noch einmal.' }, 429);
      const table = token(14);
      const key = token(40);
      const code = token(10);
      const stub = env.TISCH.get(env.TISCH.idFromName(table));
      await stub.init(await sha256(key), await sha256(code));
      const out: NewTable = { table, key, code };
      return json(out, 201);
    }

    const m = /^\/api\/t\/([^/]+)\/(.+)$/.exec(url.pathname);
    if (!m || !isToken(m[1])) return json({ fehler: 'Unbekannte Adresse.' }, 404);
    const stub = env.TISCH.get(env.TISCH.idFromName(m[1]));
    const inner = new URL(`https://tisch/x/${m[2]}${url.search}`);
    return stub.fetch(new Request(inner, request));
  },
} satisfies ExportedHandler<Env>;

interface Meta {
  keyHash: string;
  codeHash: string;
  createdAt: number;
}

interface Attachment {
  role: 'sl' | 'spieler';
  device: string;
  name: string;
}

/** Nach so langer Ruhe löscht sich ein Tisch selbst. */
const IDLE_MS = 60 * 24 * 60 * 60 * 1000;
/** So lange bleibt ein hochgeladenes, (noch) nicht gezeigtes Bild liegen – Zeit zwischen Hochladen und Zeigen. */
const FRESH_MS = 10 * 60 * 1000;

/** Ein Tisch: die Geräte einer Gruppe, was gerade gezeigt wird, „Bisher gezeigt“ und die Bilder dazu. */
export class Tisch extends DurableObject<Env> {
  private sql: SqlStorage;
  private ready = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    // Halten die Verbindung offen, ohne den Tisch aufzuwecken.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  /** Tabellen erst anlegen, wenn es den Tisch wirklich gibt – eine erfundene Kennung schreibt nie etwas. */
  private tables(): void {
    if (this.ready) return;
    this.sql.exec('CREATE TABLE IF NOT EXISTS bild (hash TEXT PRIMARY KEY, typ TEXT NOT NULL, daten BLOB NOT NULL, am INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS geraet (id TEXT PRIMARY KEY, name TEXT NOT NULL, gesehen INTEGER NOT NULL)');
    this.ready = true;
  }

  async init(keyHash: string, codeHash: string): Promise<void> {
    if (await this.ctx.storage.get<Meta>('meta')) return;
    const meta: Meta = { keyHash, codeHash, createdAt: Date.now() };
    await this.ctx.storage.put('meta', meta);
    this.tables();
    await this.touch();
  }

  /** Benutzt: die Frist bis zum Selbstlöschen beginnt neu. */
  private async touch(): Promise<void> {
    await this.ctx.storage.setAlarm(Date.now() + IDLE_MS);
  }

  override async alarm(): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) this.dismiss(ws, CLOSE_DISSOLVED, 'Tisch aufgelöst');
    await this.ctx.storage.deleteAll();
    this.ready = false;
  }

  private async meta(): Promise<Meta | null> {
    return (await this.ctx.storage.get<Meta>('meta')) ?? null;
  }

  private async isGm(request: Request, meta: Meta): Promise<boolean> {
    const auth = request.headers.get('Authorization') ?? '';
    const key = auth.startsWith('Bearer ') ? auth.slice(7) : new URL(request.url).searchParams.get('k');
    return isToken(key, 10, 80) && (await sha256(key)) === meta.keyHash;
  }

  private async isPlayer(request: Request, meta: Meta): Promise<boolean> {
    const code = new URL(request.url).searchParams.get('k');
    return isToken(code, 6, 40) && (await sha256(code)) === meta.codeHash;
  }

  private async shown(): Promise<{ shown: ShownItem | null; history: ShownItem[] }> {
    const shown = (await this.ctx.storage.get<ShownItem | null>('shown')) ?? null;
    const history = (await this.ctx.storage.get<ShownItem[]>('history')) ?? [];
    return { shown, history };
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Geschlossene Verbindungen räumt Cloudflare selbst auf.
    }
  }

  private broadcast(msg: ServerMessage, tag?: 'sl' | 'spieler'): void {
    for (const ws of this.ctx.getWebSockets(tag)) this.send(ws, msg);
  }

  /** Erst Abschied sagen, dann schließen – so erfährt das Gerät den Grund in jedem Fall. */
  private dismiss(ws: WebSocket, code: number, reason: string): void {
    this.send(ws, { t: 'bye', code });
    try {
      ws.close(code, reason);
    } catch {
      // schon zu
    }
  }

  private onlineDevices(except?: WebSocket): Set<string> {
    const online = new Set<string>();
    for (const ws of this.ctx.getWebSockets('spieler')) {
      if (ws === except) continue;
      const a = ws.deserializeAttachment() as Attachment | null;
      if (a && ws.readyState === WebSocket.OPEN) online.add(a.device);
    }
    return online;
  }

  private players(except?: WebSocket): PlayerDevice[] {
    const online = this.onlineDevices(except);
    return this.sql
      .exec<{ id: string; name: string; gesehen: number }>('SELECT id, name, gesehen FROM geraet')
      .toArray()
      .map((d) => ({ device: d.id, name: d.name, online: online.has(d.id), lastSeen: d.gesehen }))
      .sort((a, b) => Number(b.online) - Number(a.online) || b.lastSeen - a.lastSeen);
  }

  private tellGm(except?: WebSocket): void {
    this.broadcast({ t: 'players', players: this.players(except) }, 'sl');
  }

  override async fetch(request: Request): Promise<Response> {
    const meta = await this.meta();
    if (!meta) return json({ fehler: 'Diesen Tisch gibt es nicht.' }, 404);
    this.tables();
    const path = new URL(request.url).pathname.replace(/^\/x\//, '');

    if (path === 'ws') return this.openSocket(request, meta);

    const img = /^bild\/([0-9a-f]{64})$/.exec(path);
    if (img && isImageHash(img[1])) return this.image(request, meta, img[1]);

    if (path === 'pruefen') {
      if (await this.isGm(request, meta)) return json({ rolle: 'sl' });
      if (await this.isPlayer(request, meta)) return json({ rolle: 'spieler' });
      return json({ fehler: 'Nicht berechtigt.' }, 403);
    }

    if (request.method !== 'POST') return json({ fehler: 'Unbekannte Adresse.' }, 404);
    if (!(await this.isGm(request, meta))) return json({ fehler: 'Nicht berechtigt.' }, 403);
    await this.touch();

    if (path === 'zeigen') {
      const body = (await request.json().catch(() => null)) as { title?: unknown; image?: unknown } | null;
      const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 200) : '';
      const image = typeof body?.image === 'string' && isImageHash(body.image) ? body.image : null;
      if (title === '' && !image) return json({ fehler: 'Nichts zu zeigen.' }, 400);
      if (image && this.sql.exec('SELECT 1 FROM bild WHERE hash = ?', image).toArray().length === 0) {
        return json({ fehler: 'Das Bild fehlt beim Dienst.' }, 409);
      }
      const item: ShownItem = { id: token(12), title, image, at: Date.now() };
      const { history } = await this.shown();
      const next = pushHistory(history, item);
      await this.ctx.storage.put({ shown: item, history: next });
      this.prune(next);
      this.broadcast({ t: 'shown', shown: item, history: next });
      return json({ shown: item });
    }
    if (path === 'ausblenden') {
      const { history } = await this.shown();
      await this.ctx.storage.put('shown', null);
      this.broadcast({ t: 'shown', shown: null, history });
      return json({ shown: null });
    }
    if (path === 'verlauf-leeren') {
      const { shown } = await this.shown();
      const history = shown ? [shown] : [];
      await this.ctx.storage.put('history', history);
      this.prune(history);
      this.broadcast({ t: 'shown', shown, history });
      return json({ history });
    }
    if (path === 'geraet-trennen') {
      const body = (await request.json().catch(() => null)) as { device?: unknown } | null;
      const device = typeof body?.device === 'string' ? body.device : '';
      this.sql.exec('DELETE FROM geraet WHERE id = ?', device);
      for (const ws of this.ctx.getWebSockets('spieler')) {
        const a = ws.deserializeAttachment() as Attachment | null;
        if (a?.device === device) this.dismiss(ws, CLOSE_REMOVED, 'Vom Spielleiter getrennt');
      }
      this.tellGm();
      return json({ ok: true });
    }
    if (path === 'neuer-code') {
      const code = token(10);
      await this.ctx.storage.put('meta', { ...meta, codeHash: await sha256(code) });
      for (const ws of this.ctx.getWebSockets('spieler')) this.dismiss(ws, CLOSE_REMOVED, 'Neuer Einladungslink');
      this.sql.exec('DELETE FROM geraet');
      this.tellGm();
      const out: NewCode = { code };
      return json(out);
    }
    if (path === 'aufloesen') {
      for (const ws of this.ctx.getWebSockets()) this.dismiss(ws, CLOSE_DISSOLVED, 'Tisch aufgelöst');
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      this.ready = false;
      return json({ ok: true });
    }
    return json({ fehler: 'Unbekannte Adresse.' }, 404);
  }

  /** Bilder, die weder gezeigt werden noch in „Bisher gezeigt“ stehen, fallen weg – frisch hochgeladene erst später. */
  private prune(history: ShownItem[]): void {
    const keep = history.map((h) => h.image).filter((h): h is string => h !== null);
    const old = Date.now() - FRESH_MS;
    if (keep.length === 0) this.sql.exec('DELETE FROM bild WHERE am < ?', old);
    else this.sql.exec(`DELETE FROM bild WHERE am < ? AND hash NOT IN (${keep.map(() => '?').join(',')})`, old, ...keep);
  }

  private async image(request: Request, meta: Meta, hash: string): Promise<Response> {
    if (request.method === 'PUT') {
      if (!(await this.isGm(request, meta))) return json({ fehler: 'Nicht berechtigt.' }, 403);
      const type = request.headers.get('Content-Type') ?? '';
      if (!/^image\/(jpeg|png|webp|gif)$/.test(type)) return json({ fehler: 'Nur Bilder.' }, 415);
      const data = await request.arrayBuffer();
      if (data.byteLength === 0 || data.byteLength > IMAGE_LIMIT) return json({ fehler: 'Das Bild ist zu groß.' }, 413);
      if ((await sha256(data)) !== hash) return json({ fehler: 'Das Bild kam beschädigt an.' }, 400);
      this.prune((await this.shown()).history);
      const count = this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM bild').one().n;
      if (count >= IMAGE_COUNT_LIMIT) return json({ fehler: 'Der Tisch hat gerade zu viele Bilder. Leere „Bisher gezeigt“ und versuche es noch einmal.' }, 507);
      this.sql.exec('INSERT OR REPLACE INTO bild (hash, typ, daten, am) VALUES (?, ?, ?, ?)', hash, type, data, Date.now());
      await this.touch();
      return json({ ok: true }, 201);
    }
    const gm = await this.isGm(request, meta);
    if (!gm && !(await this.isPlayer(request, meta))) return reply(null, 403);
    const row = this.sql.exec<{ typ: string; daten: ArrayBuffer }>('SELECT typ, daten FROM bild WHERE hash = ?', hash).toArray()[0];
    // Für den Spielleiter heißt „fehlt“ nur „noch hochladen“ – 200 mit Angabe, damit kein Fehler in der Konsole steht.
    if (!row) return gm && request.method === 'HEAD' ? reply(null, 204) : reply(null, 404);
    const headers = { 'Content-Type': row.typ, 'Cache-Control': 'private, max-age=31536000, immutable' };
    return reply(request.method === 'HEAD' ? null : row.daten, 200, headers);
  }

  /** Neues Gerät eintragen; ist der Tisch voll, macht das am längsten nicht gesehene, nicht verbundene Platz. */
  private admit(device: string, name: string): boolean {
    const known = this.sql.exec('SELECT 1 FROM geraet WHERE id = ?', device).toArray().length > 0;
    if (!known) {
      const count = this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM geraet').one().n;
      if (count >= DEVICE_LIMIT) {
        const online = this.onlineDevices();
        const oldest = this.sql
          .exec<{ id: string }>('SELECT id FROM geraet ORDER BY gesehen ASC')
          .toArray()
          .find((d) => !online.has(d.id));
        if (!oldest) return false;
        this.sql.exec('DELETE FROM geraet WHERE id = ?', oldest.id);
      }
    }
    this.sql.exec('INSERT OR REPLACE INTO geraet (id, name, gesehen) VALUES (?, ?, ?)', device, name, Date.now());
    return true;
  }

  private async openSocket(request: Request, meta: Meta): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return json({ fehler: 'Nur Live-Verbindung.' }, 426);
    const q = new URL(request.url).searchParams;
    const role = q.get('rolle') === 'sl' ? 'sl' : 'spieler';
    let attachment: Attachment;
    if (role === 'sl') {
      if (!(await this.isGm(request, meta))) return json({ fehler: 'Nicht berechtigt.' }, 403);
      attachment = { role, device: 'sl', name: 'Spielleitung' };
      await this.touch();
    } else {
      if (!(await this.isPlayer(request, meta))) return json({ fehler: 'Der Einladungslink stimmt nicht (mehr).' }, 403);
      const device = q.get('geraet');
      if (!isToken(device, 8, 40)) return json({ fehler: 'Gerät unbekannt.' }, 400);
      const name = (q.get('name') ?? '').trim().slice(0, 40) || 'Ohne Namen';
      if (!this.admit(device, name)) return json({ fehler: 'Am Tisch ist gerade kein Platz mehr.' }, 409);
      attachment = { role, device, name };
    }
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server, [role]);
    server.serializeAttachment(attachment);
    const { shown, history } = await this.shown();
    this.send(server, { t: 'hello', name: attachment.name, shown, history });
    if (role === 'sl') this.send(server, { t: 'players', players: this.players() });
    else this.tellGm();
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(): Promise<void> {
    // Geräte senden nichts außer „ping“ (das beantwortet Cloudflare selbst).
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    const a = ws.deserializeAttachment() as Attachment | null;
    if (a?.role !== 'spieler' || !(await this.meta())) return;
    this.tables();
    this.sql.exec('UPDATE geraet SET gesehen = ? WHERE id = ?', Date.now(), a.device);
    this.tellGm(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }
}

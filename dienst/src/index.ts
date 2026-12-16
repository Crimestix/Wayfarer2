/**
 * Dienst für die Spieler-App.
 *
 * - `POST /api/tische` legt einen Tisch an und gibt Kennung, Schlüssel des Spielleiters und Beitrittscode zurück.
 *   Gespeichert werden nur Prüfsummen von Schlüssel und Code.
 * - `/api/t/<tisch>/…` geht an den Tisch (ein Durable Object):
 *   - `ws` – Live-Verbindung. Spielleiter: `rolle=sl&k=<Schlüssel>`; Spieler: `rolle=spieler&k=<Code>&geraet=…&name=…`.
 *   - `zeigen` (POST, Spielleiter) – Titel und Bild auf alle Geräte; `ausblenden`, `verlauf-leeren` ebenso.
 *   - `bild/<prüfsumme>` – PUT/HEAD für den Spielleiter, GET für Spieler (`?k=<Code>`).
 *   - `pruefen` – stimmt Schlüssel oder Code? (200 mit Rolle, 403, oder 404 wenn es den Tisch nicht gibt)
 * - Alles andere ist die Spieler-App selbst (Ordner public).
 */
import { DurableObject } from 'cloudflare:workers';
import {
  IMAGE_LIMIT,
  isImageHash,
  isToken,
  pushHistory,
  type NewTable,
  type PlayerDevice,
  type ServerMessage,
  type ShownItem,
} from '../../src/domain/playerProtocol';

interface Env {
  TISCH: DurableObjectNamespace<Tisch>;
  ASSETS: Fetcher;
}

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};

function reply(body: BodyInit | null, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { ...CORS, ...headers } });
}

function json(value: unknown, status = 200): Response {
  return reply(JSON.stringify(value), status, { 'Content-Type': 'application/json; charset=utf-8' });
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

function token(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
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

type Devices = Record<string, { name: string; lastSeen: number }>;

/** Ein Tisch: die Geräte einer Gruppe, was gerade gezeigt wird, „Bisher gezeigt“ und die Bilder dazu. */
export class Tisch extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS bild (hash TEXT PRIMARY KEY, typ TEXT NOT NULL, daten BLOB NOT NULL, am INTEGER NOT NULL)');
    // Halten die Verbindung offen, ohne den Tisch aufzuwecken.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async init(keyHash: string, codeHash: string): Promise<void> {
    if (await this.ctx.storage.get<Meta>('meta')) return;
    const meta: Meta = { keyHash, codeHash, createdAt: Date.now() };
    await this.ctx.storage.put('meta', meta);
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

  private async players(): Promise<PlayerDevice[]> {
    const devices = (await this.ctx.storage.get<Devices>('devices')) ?? {};
    const online = new Set<string>();
    for (const ws of this.ctx.getWebSockets('spieler')) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (a && ws.readyState === WebSocket.OPEN) online.add(a.device);
    }
    return Object.entries(devices)
      .map(([device, d]) => ({ device, name: d.name, online: online.has(device), lastSeen: d.lastSeen }))
      .sort((a, b) => Number(b.online) - Number(a.online) || b.lastSeen - a.lastSeen);
  }

  private async tellGm(): Promise<void> {
    this.broadcast({ t: 'players', players: await this.players() }, 'sl');
  }

  override async fetch(request: Request): Promise<Response> {
    const meta = await this.meta();
    if (!meta) return json({ fehler: 'Diesen Tisch gibt es nicht.' }, 404);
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
    if (path === 'geraet-entfernen') {
      const body = (await request.json().catch(() => null)) as { device?: unknown } | null;
      const device = typeof body?.device === 'string' ? body.device : '';
      const devices = (await this.ctx.storage.get<Devices>('devices')) ?? {};
      delete devices[device];
      await this.ctx.storage.put('devices', devices);
      for (const ws of this.ctx.getWebSockets('spieler')) {
        const a = ws.deserializeAttachment() as Attachment | null;
        if (a?.device === device) ws.close(4003, 'Vom Spielleiter entfernt');
      }
      await this.tellGm();
      return json({ ok: true });
    }
    return json({ fehler: 'Unbekannte Adresse.' }, 404);
  }

  /** Bilder, die weder gezeigt werden noch in „Bisher gezeigt“ stehen, fallen weg. */
  private prune(history: ShownItem[]): void {
    const keep = history.map((h) => h.image).filter((h): h is string => h !== null);
    if (keep.length === 0) this.sql.exec('DELETE FROM bild');
    else this.sql.exec(`DELETE FROM bild WHERE hash NOT IN (${keep.map(() => '?').join(',')})`, ...keep);
  }

  private async image(request: Request, meta: Meta, hash: string): Promise<Response> {
    if (request.method === 'PUT') {
      if (!(await this.isGm(request, meta))) return json({ fehler: 'Nicht berechtigt.' }, 403);
      const type = request.headers.get('Content-Type') ?? '';
      if (!/^image\/(jpeg|png|webp|gif)$/.test(type)) return json({ fehler: 'Nur Bilder.' }, 415);
      const data = await request.arrayBuffer();
      if (data.byteLength === 0 || data.byteLength > IMAGE_LIMIT) return json({ fehler: 'Bild zu groß.' }, 413);
      if ((await sha256(data)) !== hash) return json({ fehler: 'Prüfsumme passt nicht.' }, 400);
      this.sql.exec('INSERT OR REPLACE INTO bild (hash, typ, daten, am) VALUES (?, ?, ?, ?)', hash, type, data, Date.now());
      return json({ ok: true }, 201);
    }
    const gm = await this.isGm(request, meta);
    if (!gm && !(await this.isPlayer(request, meta))) return reply(null, 403);
    const row = this.sql.exec<{ typ: string; daten: ArrayBuffer }>('SELECT typ, daten FROM bild WHERE hash = ?', hash).toArray()[0];
    if (!row) return reply(null, 404);
    const headers = { 'Content-Type': row.typ, 'Cache-Control': 'private, max-age=31536000, immutable' };
    return reply(request.method === 'HEAD' ? null : row.daten, 200, headers);
  }

  private async openSocket(request: Request, meta: Meta): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return json({ fehler: 'Nur Live-Verbindung.' }, 426);
    const q = new URL(request.url).searchParams;
    const role = q.get('rolle') === 'sl' ? 'sl' : 'spieler';
    let attachment: Attachment;
    if (role === 'sl') {
      if (!(await this.isGm(request, meta))) return json({ fehler: 'Nicht berechtigt.' }, 403);
      attachment = { role, device: 'sl', name: 'Spielleitung' };
    } else {
      if (!(await this.isPlayer(request, meta))) return json({ fehler: 'Der Einladungslink stimmt nicht (mehr).' }, 403);
      const device = q.get('geraet');
      if (!isToken(device, 8, 40)) return json({ fehler: 'Gerät unbekannt.' }, 400);
      const name = (q.get('name') ?? '').trim().slice(0, 40) || 'Ohne Namen';
      attachment = { role, device, name };
      const devices = (await this.ctx.storage.get<Devices>('devices')) ?? {};
      devices[device] = { name, lastSeen: Date.now() };
      await this.ctx.storage.put('devices', devices);
    }
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server, [role]);
    server.serializeAttachment(attachment);
    const { shown, history } = await this.shown();
    this.send(server, { t: 'hello', name: attachment.name, shown, history });
    if (role === 'sl') this.send(server, { t: 'players', players: await this.players() });
    else await this.tellGm();
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(): Promise<void> {
    // Geräte senden nichts außer „ping“ (das beantwortet Cloudflare selbst).
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    const a = ws.deserializeAttachment() as Attachment | null;
    if (a?.role !== 'spieler') return;
    const devices = (await this.ctx.storage.get<Devices>('devices')) ?? {};
    const d = devices[a.device];
    if (d) {
      d.lastSeen = Date.now();
      await this.ctx.storage.put('devices', devices);
    }
    await this.tellGm();
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }
}

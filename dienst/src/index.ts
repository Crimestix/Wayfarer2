/**
 * Dienst für die Spieler-App.
 *
 * - `POST /api/tische` legt einen Tisch an und gibt Kennung, Schlüssel des Spielleiters und Beitrittscode zurück.
 *   Gespeichert werden nur Prüfsummen von Schlüssel und Code. Je Internetanschluss höchstens wenige Tische pro Minute.
 * - `/api/t/<tisch>/…` geht an den Tisch (ein Durable Object):
 *   - `beitreten` (POST {code, name, versuch?}) – mit dem Einladungscode ein persönlicher Spieler werden. Antwort {player, key,
 *     name}; dauerhaft bleibt nur die Prüfsumme des Schlüssels (im Klartext nur, bis Weltwerk ihn gespeichert hat –
 *     für „Persönlichen Link kopieren“). Mit demselben `versuch` noch einmal: derselbe Spieler (Antwort ging verloren). Gebremst je Internetanschluss, höchstens PLAYER_LIMIT.
 *   - `ws` – Live-Verbindung. Spielleiter: `rolle=sl&k=<Schlüssel>`; Spieler persönlich: `rolle=spieler&p=<Spieler>&
 *     s=<Schlüssel>&geraet=…`; nur „Zeigen“ wie bisher: `rolle=spieler&k=<Code>&geraet=…&name=…`.
 *     Nachrichten der Geräte: `sync`, `push` (Figuren und die Gruppe), beim Spielleiter dazu `stored` und `fieldSet`.
 *     Die Gruppe (GROUP_DOC, docs/gruppe.md) liegt in derselben Tabelle wie die Figuren, zählt aber nirgends als eine;
 *     verteilt wird sie nur an Verbindungen, deren `sync` nach ihr fragte.
 *   - `zeigen` (POST, Spielleiter) – Titel und Bild auf alle Geräte; `ausblenden`, `verlauf-leeren` ebenso.
 *   - `geraet-trennen`, `neuer-code` (tauscht nur den Code), `aufloesen` (nur, wenn Weltwerk jede Figur gesichert hat).
 *   - `spieler-link` (POST {player}) – neuer persönlicher Link, der alte gilt nicht mehr (hebt eine Sperre auf).
 *   - `spieler-sperren` (POST {player, blocked?}) – persönlichen Link sperren bzw. mit blocked:false entsperren.
 *   - `figur-zuordnen` (POST {char, player}) – Figur einem anderen Spieler geben (Notlösung bei Doppelten).
 *   - `spieler-entfernen` (POST {player}) – Spieler samt Geräten und Figuren vom Tisch (nur, wenn Weltwerk seine
 *     Figuren gesichert hat; sie bleiben als Seiten in der Kampagne). Gibt seinen Platz frei.
 *   - `bild/<prüfsumme>` – PUT/HEAD für den Spielleiter und persönliche Spieler, GET für alle am Tisch.
 *   - `regeln/<prüfsumme>` – Regelwerk für den Charakterbau (gzip-gepacktes JSON, siehe src/domain/rulesPackage.ts):
 *     PUT und HEAD nur der Spielleiter, GET der Spielleiter und persönliche Spieler (nur Blobs der Freigabe). Die
 *     Freigabe selbst kommt als Nachricht `rules` über die Live-Verbindung und geht an alle Geräte.
 *   - `pruefen` – stimmt Schlüssel, Code oder persönlicher Link? (200 mit Rolle, 403, oder 404 ohne Tisch)
 * - Alles andere ist die Spieler-App selbst (Ordner public).
 *
 * Was entschieden wird (Figuren annehmen, Auflösen erlaubt?), steht als reine Funktion in src/domain/playerTable.ts.
 *
 * Schutz der kostenlosen Stufe: Ein Tisch ohne Anlage schreibt nie etwas; Bilder, Geräte, Spieler und Figuren sind je
 * Tisch begrenzt; ein push schreibt genau eine Zeile und ist gebremst (je Verbindung und je Tisch und Tag); ein Tisch,
 * den 60 Tage niemand benutzt, löscht sich selbst – aber nur, wenn Weltwerk alle Figuren gesichert hat (sonst 30 Tage
 * später noch einmal, höchstens bis 180 Tage nach der letzten Verbindung des Spielleiters).
 */
import { DurableObject } from 'cloudflare:workers';
import { jsonBytes, type CharDoc, type CharEntries } from '../../src/domain/charDoc';
import {
  CLOSE_DISSOLVED,
  CLOSE_REMOVED,
  DEVICE_LIMIT,
  FIELDSET_LIMIT,
  GROUP_DOC,
  IMAGE_COUNT_LIMIT,
  IMAGE_LIMIT,
  isImageHash,
  isJoinAttempt,
  isRulesHash,
  isToken,
  RULES_BLOB_MAX,
  parseClientMessage,
  pushHistory,
  type CharacterFieldSet,
  type CharMessage,
  type JoinReply,
  type NewCode,
  type NewPlayerKey,
  type NewTable,
  type PushMessage,
  type RulesRelease,
  type ServerMessage,
  type ShownItem,
} from '../../src/domain/playerProtocol';
import {
  acceptPush,
  acceptRelease,
  alarmDecision,
  cleanPlayerName,
  countWrite,
  deviceList,
  dissolveBlock,
  groupReply,
  hearsGroup,
  helloMessage,
  IDLE_MS,
  isGroup,
  mayAddPlayer,
  mayDissolve,
  mayRemovePlayer,
  mayReadRulesBlob,
  mayStoreImage,
  mayStoreRulesBlob,
  PENDING_KEY_MS,
  personalDeviceName,
  playerAccounts,
  playerCredentials,
  PUSH_RATE,
  recordStored,
  rulesBlobsToDrop,
  rulesUploadError,
  syncReply,
  takeToken,
  type Bucket,
  type DayCount,
  type DeviceRow,
  type PlayerRow,
  type RulesBlobRow,
  type Who,
} from '../../src/domain/playerTable';

interface Env {
  TISCH: DurableObjectNamespace<Tisch>;
  ASSETS: Fetcher;
  ANLEGEN: RateLimit;
  BEITRETEN: RateLimit;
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

async function sha256(data: string | ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const clientIp = (request: Request): string => request.headers.get('CF-Connecting-IP') ?? 'unbekannt';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (request.method === 'OPTIONS') return reply(null, 204);

    if (url.pathname === '/api/tische' && request.method === 'POST') {
      const { success } = await env.ANLEGEN.limit({ key: clientIp(request) });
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
    if (m[2] === 'beitreten' && request.method === 'POST') {
      const { success } = await env.BEITRETEN.limit({ key: clientIp(request) });
      if (!success) return json({ fehler: 'Zu viele Anmeldungen auf einmal. Bitte in einer Minute noch einmal.' }, 429);
    }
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
  /** Persönlich angemeldeter Spieler; fehlt bzw. null = nur über den Einladungscode („Zeigen“). */
  player?: string | null;
  /** `sync` fragte nach der Gruppe: nur solche Verbindungen bekommen sie. */
  group?: boolean;
}

/** So lange bleibt ein hochgeladenes, (noch) nicht gezeigtes Bild liegen – Zeit zwischen Hochladen und Zeigen. */
const FRESH_MS = 10 * 60 * 1000;
/** Die Frist bis zum Selbstlöschen wird höchstens so oft neu gesetzt (spart Schreibzeilen). */
const TOUCH_EVERY_MS = 6 * 60 * 60 * 1000;

/** Schlüssel im Speicher neben `meta`: Bestätigungen des Spielleiters und der Bogen der Spielerfigur. */
const SL_ACKED = 'slAcked';
const FIELD_SET = 'fieldSet';
/** Letzte Verbindung des Spielleiters (für den Alarm) und die heute geschriebenen Figuren-Stände (Bremse). */
const SL_SEEN = 'slSeen';
const WRITES = 'writes';
/** Gültige Freigabe des Regelwerks (RulesRelease oder null). */
const RULES = 'regeln';
/** Der Zähler der Schreibvorgänge wird nur jedes so vielte Mal gespeichert (spart Schreibzeilen). */
const WRITES_SAVE_EVERY = 100;

const playerTag = (id: string): string => `p:${id}`;

type CharRow = {
  id: string;
  spieler: string;
  daten: string;
  rev: number;
};

/** Ein Tisch: Geräte, Spieler und ihre Figuren, was gerade gezeigt wird, „Bisher gezeigt“ und die Bilder dazu. */
export class Tisch extends DurableObject<Env> {
  private sql: SqlStorage;
  private ready = false;
  private touchedAt = 0;
  private slSeenAt = 0;
  /** Bremse für push je Verbindung (nur im Speicher; nach dem Aufwachen beginnt sie voll). */
  private buckets = new WeakMap<WebSocket, Bucket>();
  private writes: DayCount | null = null;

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
    // Tische aus 0.1.17 haben die Spalte noch nicht.
    const cols = this.sql.exec<{ name: string }>("SELECT name FROM pragma_table_info('geraet')").toArray();
    if (!cols.some((c) => c.name === 'spieler')) this.sql.exec('ALTER TABLE geraet ADD COLUMN spieler TEXT');
    // offen: Schlüssel aus dem Beitritt im Klartext, nur bis Weltwerk ihn gespeichert hat (dann NULL).
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS spieler (id TEXT PRIMARY KEY, name TEXT NOT NULL, schluessel TEXT NOT NULL, erstellt INTEGER NOT NULL, gesehen INTEGER NOT NULL, gesperrt INTEGER NOT NULL DEFAULT 0, offen TEXT)',
    );
    const pcols = this.sql.exec<{ name: string }>("SELECT name FROM pragma_table_info('spieler')").toArray();
    if (!pcols.some((c) => c.name === 'offen')) this.sql.exec('ALTER TABLE spieler ADD COLUMN offen TEXT');
    this.sql.exec('CREATE TABLE IF NOT EXISTS figur (id TEXT PRIMARY KEY, spieler TEXT NOT NULL, daten TEXT NOT NULL, rev INTEGER NOT NULL, geaendert INTEGER NOT NULL)');
    // von: Spieler, der das Bild hochgeladen hat (NULL = Spielleiter) – für getrennte Grenzen.
    const bcols = this.sql.exec<{ name: string }>("SELECT name FROM pragma_table_info('bild')").toArray();
    if (!bcols.some((c) => c.name === 'von')) this.sql.exec('ALTER TABLE bild ADD COLUMN von TEXT');
    // Regelwerk für den Charakterbau: gepackte Stücke unter ihrer Prüfsumme (ab 0.1.19).
    this.sql.exec('CREATE TABLE IF NOT EXISTS regel (hash TEXT PRIMARY KEY, daten BLOB NOT NULL, am INTEGER NOT NULL)');
    this.ready = true;
  }

  async init(keyHash: string, codeHash: string): Promise<void> {
    if (await this.ctx.storage.get<Meta>('meta')) return;
    const meta: Meta = { keyHash, codeHash, createdAt: Date.now() };
    await this.ctx.storage.put('meta', meta);
    this.tables();
    await this.touch(true);
  }

  /** Benutzt: die Frist bis zum Selbstlöschen beginnt neu (höchstens alle paar Stunden geschrieben). */
  private async touch(force = false): Promise<void> {
    const now = Date.now();
    if (!force && now - this.touchedAt < TOUCH_EVERY_MS) return;
    this.touchedAt = now;
    await this.ctx.storage.setAlarm(now + IDLE_MS);
  }

  /** Der Spielleiter war da (höchstens alle paar Stunden geschrieben). */
  private async markSl(): Promise<void> {
    const now = Date.now();
    if (now - this.slSeenAt < TOUCH_EVERY_MS) return;
    this.slSeenAt = now;
    await this.ctx.storage.put(SL_SEEN, now);
  }

  /**
   * Nach 60 Tagen Ruhe: löschen, wenn Weltwerk alles gesichert hat – sonst in 30 Tagen noch einmal fragen, aber nur
   * bis 180 Tage nach der letzten Verbindung des Spielleiters.
   */
  override async alarm(): Promise<void> {
    const meta = await this.meta();
    if (meta) {
      this.tables();
      const slSeen = (await this.ctx.storage.get<number>(SL_SEEN)) ?? meta.createdAt;
      const decision = alarmDecision(await this.slAcked(), this.charRevs(), Date.now(), slSeen);
      if (!decision.dissolve) {
        await this.ctx.storage.setAlarm(decision.retryAt);
        return;
      }
    }
    await this.wipe();
  }

  /** Alles weg: Geräte verabschieden, Speicher leeren. Nur nach mayDissolve aufrufen. */
  private async wipe(): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) this.dismiss(ws, CLOSE_DISSOLVED, 'Tisch aufgelöst');
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.ready = false;
  }

  private async meta(): Promise<Meta | null> {
    return (await this.ctx.storage.get<Meta>('meta')) ?? null;
  }

  private async slAcked(): Promise<Record<string, number>> {
    return (await this.ctx.storage.get<Record<string, number>>(SL_ACKED)) ?? {};
  }

  private async fieldSet(): Promise<CharacterFieldSet | null> {
    return (await this.ctx.storage.get<CharacterFieldSet | null>(FIELD_SET)) ?? null;
  }

  private async isGm(request: Request, meta: Meta): Promise<boolean> {
    const auth = request.headers.get('Authorization') ?? '';
    const key = auth.startsWith('Bearer ') ? auth.slice(7) : new URL(request.url).searchParams.get('k');
    return isToken(key, 10, 80) && (await sha256(key)) === meta.keyHash;
  }

  /** Nur über den Einladungscode (`?k=`) – reicht für „Zeigen“. */
  private async isGuest(request: Request, meta: Meta): Promise<boolean> {
    const code = new URL(request.url).searchParams.get('k');
    return isToken(code, 6, 40) && (await sha256(code)) === meta.codeHash;
  }

  /** Persönlich angemeldeter Spieler (`?p=&s=`); gesperrte gelten nicht. */
  private async player(request: Request): Promise<PlayerRow | null> {
    const q = new URL(request.url).searchParams;
    const cred = playerCredentials((n) => q.get(n));
    if (!cred) return null;
    const row = this.sql
      .exec<{ id: string; name: string; schluessel: string; erstellt: number; gesehen: number; gesperrt: number }>('SELECT * FROM spieler WHERE id = ?', cred.player)
      .toArray()[0];
    if (!row || row.gesperrt !== 0 || (await sha256(cred.key)) !== row.schluessel) return null;
    return { id: row.id, name: row.name, createdAt: row.erstellt, lastSeen: row.gesehen, blocked: false };
  }

  private async shown(): Promise<{ shown: ShownItem | null; history: ShownItem[] }> {
    const shown = (await this.ctx.storage.get<ShownItem | null>('shown')) ?? null;
    const history = (await this.ctx.storage.get<ShownItem[]>('history')) ?? [];
    return { shown, history };
  }

  private async rules(): Promise<RulesRelease | null> {
    return (await this.ctx.storage.get<RulesRelease | null>(RULES)) ?? null;
  }

  private rulesRows(): RulesBlobRow[] {
    return this.sql
      .exec<{ hash: string; bytes: number; am: number }>('SELECT hash, length(daten) AS bytes, am FROM regel')
      .toArray()
      .map((r) => ({ hash: r.hash, bytes: r.bytes, at: r.am }));
  }

  private dropRules(hashes: readonly string[]): void {
    for (const h of hashes) this.sql.exec('DELETE FROM regel WHERE hash = ?', h);
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Geschlossene Verbindungen räumt Cloudflare selbst auf.
    }
  }

  private broadcast(msg: ServerMessage, tag?: string): void {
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

  // ---------------------------------------------------------------- Figuren

  /** Alles, was gesichert sein muss, bevor der Tisch weg darf: die Figuren und die Gruppe. */
  private charRevs(): { id: string; rev: number }[] {
    return this.sql.exec<{ id: string; rev: number }>('SELECT id, rev FROM figur').toArray();
  }

  private toDoc(r: CharRow): CharDoc {
    return { id: r.id, owner: r.spieler, rev: r.rev, e: JSON.parse(r.daten) as CharEntries };
  }

  private loadChar(id: string): CharDoc | null {
    const r = this.sql.exec<CharRow>('SELECT id, spieler, daten, rev FROM figur WHERE id = ?', id).toArray()[0];
    return r ? this.toDoc(r) : null;
  }

  /** Figuren, die `who` sehen darf (Spieler: nur eigene – gar nicht erst geladen, was ihm nicht gehört). */
  private loadChars(who: Who): CharDoc[] {
    const rows =
      who.role === 'sl'
        ? this.sql.exec<CharRow>('SELECT id, spieler, daten, rev FROM figur WHERE id <> ?', GROUP_DOC).toArray()
        : this.sql.exec<CharRow>('SELECT id, spieler, daten, rev FROM figur WHERE spieler = ?', who.id).toArray();
    return rows.map((r) => this.toDoc(r));
  }

  private charMetaRows(who: Who): { id: string; owner: string; rev: number }[] {
    const rows =
      who.role === 'sl'
        ? this.sql.exec<{ id: string; spieler: string; rev: number }>('SELECT id, spieler, rev FROM figur WHERE id <> ?', GROUP_DOC).toArray()
        : this.sql.exec<{ id: string; spieler: string; rev: number }>('SELECT id, spieler, rev FROM figur WHERE spieler = ?', who.id).toArray();
    return rows.map((r) => ({ id: r.id, owner: r.spieler, rev: r.rev }));
  }

  private saveChar(doc: CharDoc): void {
    this.sql.exec(
      'INSERT OR REPLACE INTO figur (id, spieler, daten, rev, geaendert) VALUES (?, ?, ?, ?, ?)',
      doc.id,
      doc.owner,
      JSON.stringify(doc.e),
      doc.rev,
      Date.now(),
    );
  }

  /** Neuer Stand einer Figur an den Spielleiter und alle Geräte ihres Besitzers. */
  private spreadChar(msg: CharMessage): void {
    this.broadcast(msg, 'sl');
    this.broadcast(msg, playerTag(msg.owner));
  }

  /** Neuer Stand der Gruppe an alle, die sie kennen (auch an das sendende Gerät). */
  private spreadGroup(msg: ServerMessage, tag?: string): void {
    for (const ws of this.ctx.getWebSockets(tag)) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (a && hearsGroup(a)) this.send(ws, msg);
    }
  }

  private groupRev(): number {
    return this.sql.exec<{ rev: number }>('SELECT rev FROM figur WHERE id = ?', GROUP_DOC).toArray()[0]?.rev ?? 0;
  }

  private whoOf(a: Attachment): Who | null {
    if (a.role === 'sl') return { role: 'sl' };
    return a.player ? { role: 'player', id: a.player } : null;
  }

  // ---------------------------------------------------------------- Spieler am Tisch

  private players(except?: WebSocket): ServerMessage {
    const online = this.onlineDevices(except);
    // Nicht abgeholte Schlüssel aus dem Beitritt bleiben nicht für immer im Klartext liegen (schreibt nur, wenn es einen gibt).
    this.sql.exec('UPDATE spieler SET offen = NULL WHERE offen IS NOT NULL AND erstellt < ?', Date.now() - PENDING_KEY_MS);
    const devices = this.sql
      .exec<{ id: string; name: string; gesehen: number; spieler: string | null }>('SELECT id, name, gesehen, spieler FROM geraet')
      .toArray()
      .map((d): DeviceRow => ({ id: d.id, name: d.name, lastSeen: d.gesehen, player: d.spieler }));
    const people = this.sql
      .exec<{ id: string; name: string; erstellt: number; gesehen: number; gesperrt: number; offen: string | null }>('SELECT id, name, erstellt, gesehen, gesperrt, offen FROM spieler')
      .toArray()
      .map((p): PlayerRow => ({ id: p.id, name: p.name, createdAt: p.erstellt, lastSeen: p.gesehen, blocked: p.gesperrt !== 0, pendingKey: p.offen }));
    // Nur den Namen aus der gespeicherten Figur lesen, nicht den ganzen Bogen.
    const chars = this.sql
      .exec<{ id: string; spieler: string; name: string | null }>("SELECT id, spieler, json_extract(daten, '$.name.v') AS name FROM figur WHERE id <> ?", GROUP_DOC)
      .toArray()
      .map((c) => ({ id: c.id, owner: c.spieler, name: typeof c.name === 'string' ? c.name : '' }));
    return { t: 'players', players: deviceList(devices, online), accounts: playerAccounts(people, devices, chars, online) };
  }

  /** Nicht gesperrte Spieler am Tisch (Vorgabe für „Gleich aufteilen“). */
  private seats(): number {
    return this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM spieler WHERE gesperrt = 0').one().n;
  }

  /** Zuletzt an die Spieler gemeldete Zahl; nach dem Einschlafen unbekannt – dann geht sie einmal öfter hinaus. */
  private toldSeats: number | null = null;

  /** Kam jemand dazu oder ging, erfahren es alle verbundenen Spieler – sonst teilte jeder durch eine andere Zahl. */
  private tellSeats(): void {
    const players = this.seats();
    if (players === this.toldSeats) return;
    this.toldSeats = players;
    for (const ws of this.ctx.getWebSockets('spieler')) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (a?.player) this.send(ws, { t: 'seats', players });
    }
  }

  private tellGm(except?: WebSocket): void {
    this.tellSeats();
    if (this.ctx.getWebSockets('sl').length === 0) return;
    this.broadcast(this.players(except), 'sl');
  }

  // ---------------------------------------------------------------- Anfragen

  override async fetch(request: Request): Promise<Response> {
    const meta = await this.meta();
    if (!meta) return json({ fehler: 'Diesen Tisch gibt es nicht.' }, 404);
    this.tables();
    const path = new URL(request.url).pathname.replace(/^\/x\//, '');

    if (path === 'ws') return this.openSocket(request, meta);

    const img = /^bild\/([0-9a-f]{64})$/.exec(path);
    if (img && isImageHash(img[1])) return this.image(request, meta, img[1]);

    const rule = /^regeln\/([0-9a-f]{64})$/.exec(path);
    if (rule && isRulesHash(rule[1])) return this.rulesBlob(request, meta, rule[1]);

    if (path === 'pruefen') {
      if (await this.isGm(request, meta)) return json({ rolle: 'sl' });
      const p = await this.player(request);
      if (p) return json({ rolle: 'spieler', player: { id: p.id, name: p.name } });
      if (await this.isGuest(request, meta)) return json({ rolle: 'spieler' });
      return json({ fehler: 'Nicht berechtigt.' }, 403);
    }

    if (request.method !== 'POST') return json({ fehler: 'Unbekannte Adresse.' }, 404);
    if (path === 'beitreten') return this.join(request, meta);
    if (!(await this.isGm(request, meta))) return json({ fehler: 'Nicht berechtigt.' }, 403);
    await this.touch();
    await this.markSl();
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const str = (k: string): string => (typeof body?.[k] === 'string' ? (body[k] as string) : '');

    if (path === 'zeigen') {
      const title = str('title').trim().slice(0, 200);
      const image = isImageHash(str('image')) ? str('image') : null;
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
      const device = str('device');
      this.sql.exec('DELETE FROM geraet WHERE id = ?', device);
      for (const ws of this.ctx.getWebSockets('spieler')) {
        const a = ws.deserializeAttachment() as Attachment | null;
        if (a?.device === device) this.dismiss(ws, CLOSE_REMOVED, 'Vom Spielleiter getrennt');
      }
      this.tellGm();
      return json({ ok: true });
    }
    if (path === 'neuer-code') {
      // Nur der Code wechselt. Spieler, ihre Schlüssel, Geräte und Figuren bleiben; getrennt werden nur Geräte, die
      // allein mit dem alten Code verbunden sind.
      const code = token(10);
      await this.ctx.storage.put('meta', { ...meta, codeHash: await sha256(code) });
      for (const ws of this.ctx.getWebSockets('spieler')) {
        const a = ws.deserializeAttachment() as Attachment | null;
        if (!a?.player) this.dismiss(ws, CLOSE_REMOVED, 'Neuer Einladungslink');
      }
      this.tellGm();
      const out: NewCode = { code };
      return json(out);
    }
    if (path === 'spieler-link') {
      const id = str('player');
      if (!this.hasPlayer(id)) return json({ fehler: 'Diesen Spieler gibt es nicht.' }, 404);
      const key = token(40);
      // Weltwerk bekommt den neuen Schlüssel direkt – ein noch offener aus dem Beitritt gilt ohnehin nicht mehr.
      this.sql.exec('UPDATE spieler SET schluessel = ?, gesperrt = 0, offen = NULL WHERE id = ?', await sha256(key), id);
      for (const ws of this.ctx.getWebSockets(playerTag(id))) this.dismiss(ws, CLOSE_REMOVED, 'Neuer persönlicher Link');
      this.tellGm();
      const out: NewPlayerKey = { player: id, key };
      return json(out);
    }
    if (path === 'spieler-sperren') {
      const id = str('player');
      if (!this.hasPlayer(id)) return json({ fehler: 'Diesen Spieler gibt es nicht.' }, 404);
      const blocked = body?.['blocked'] !== false;
      this.sql.exec('UPDATE spieler SET gesperrt = ? WHERE id = ?', blocked ? 1 : 0, id);
      if (blocked) for (const ws of this.ctx.getWebSockets(playerTag(id))) this.dismiss(ws, CLOSE_REMOVED, 'Gesperrt');
      this.tellGm();
      return json({ ok: true, blocked });
    }
    if (path === 'figur-zuordnen') {
      const id = str('player');
      const doc = isGroup(str('char')) ? null : this.loadChar(str('char'));
      if (!doc) return json({ fehler: 'Diese Figur gibt es nicht.' }, 404);
      if (!this.hasPlayer(id)) return json({ fehler: 'Diesen Spieler gibt es nicht.' }, 404);
      if (doc.owner === id) return json({ ok: true, rev: doc.rev });
      // Neuer rev: Weltwerk muss den neuen Besitzer erst speichern, bevor der Tisch aufgelöst werden darf.
      const next: CharDoc = { ...doc, owner: id, rev: doc.rev + 1 };
      this.saveChar(next);
      this.spreadChar({ t: 'char', char: next.id, owner: next.owner, rev: next.rev, e: next.e, full: true });
      // Dem bisherigen Besitzer nur, dass sie jetzt jemand anderem gehört – seine Geräte blenden sie dann aus.
      this.broadcast({ t: 'char', char: next.id, owner: next.owner, rev: next.rev, e: {}, full: false }, playerTag(doc.owner));
      this.tellGm();
      return json({ ok: true, rev: next.rev });
    }
    if (path === 'spieler-entfernen') {
      const id = str('player');
      if (!this.hasPlayer(id)) return json({ fehler: 'Diesen Spieler gibt es nicht.' }, 404);
      const chars = this.sql.exec<{ id: string; rev: number; spieler: string }>('SELECT id, rev, spieler FROM figur WHERE spieler = ?', id).toArray();
      if (!mayRemovePlayer(await this.slAcked(), chars.map((c) => ({ id: c.id, rev: c.rev, owner: c.spieler })), id)) {
        return json({ fehler: 'Weltwerk hat noch nicht alle Figuren dieses Spielers gesichert. Erst abholen, dann entfernen.' }, 409);
      }
      for (const ws of this.ctx.getWebSockets(playerTag(id))) this.dismiss(ws, CLOSE_REMOVED, 'Vom Tisch entfernt');
      this.sql.exec('DELETE FROM figur WHERE spieler = ?', id);
      this.sql.exec('DELETE FROM geraet WHERE spieler = ?', id);
      this.sql.exec('DELETE FROM spieler WHERE id = ?', id);
      this.tellGm();
      return json({ ok: true });
    }
    if (path === 'aufloesen') {
      const chars = this.charRevs();
      const slAcked = await this.slAcked();
      if (!mayDissolve(slAcked, chars)) {
        const missing = chars.filter((c) => (slAcked[c.id] ?? -1) < c.rev).map((c) => c.id);
        return json({ fehler: dissolveBlock(missing), offen: missing }, 409);
      }
      await this.wipe();
      return json({ ok: true });
    }
    return json({ fehler: 'Unbekannte Adresse.' }, 404);
  }

  private hasPlayer(id: string): boolean {
    return isToken(id) && this.sql.exec('SELECT 1 FROM spieler WHERE id = ?', id).toArray().length > 0;
  }

  /** Mit dem Einladungscode ein persönlicher Spieler werden. Gespeichert wird nur die Prüfsumme des Schlüssels. */
  private async join(request: Request, meta: Meta): Promise<Response> {
    const body = (await request.json().catch(() => null)) as { code?: unknown; name?: unknown; versuch?: unknown } | null;
    const code = typeof body?.code === 'string' ? body.code : null;
    if (!isToken(code, 6, 40) || (await sha256(code)) !== meta.codeHash) return json({ fehler: 'Der Einladungslink stimmt nicht (mehr).' }, 403);
    const name = cleanPlayerName(body?.name);
    if (!name) return json({ fehler: 'Bitte einen Namen eingeben.' }, 400);
    // Der Schlüssel folgt aus dem Geheimnis des Beitritts: Kommt dieselbe Anfrage noch einmal (die Antwort ging unterwegs
    // verloren), findet sich der Spieler über die Prüfsumme wieder – ohne zweiten Platz und ohne eigene Spalte.
    const attempt = typeof body?.versuch === 'string' && isJoinAttempt(body.versuch) ? body.versuch : null;
    const key = attempt ? (await sha256(`beitritt:${attempt}`)).slice(0, 40) : token(40);
    const keyHash = await sha256(key);
    const again = attempt ? this.sql.exec<{ id: string; name: string }>('SELECT id, name FROM spieler WHERE schluessel = ?', keyHash).toArray()[0] : undefined;
    if (again) {
      if (again.name !== name) {
        this.sql.exec('UPDATE spieler SET name = ? WHERE id = ?', name, again.id);
        this.tellGm();
      }
      const out: JoinReply = { player: again.id, key, name };
      return json(out);
    }
    const count = this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM spieler').one().n;
    if (!mayAddPlayer(count)) return json({ fehler: 'Am Tisch ist kein Platz für weitere Spieler. Frag deinen Spielleiter.' }, 409);
    const player = token(12);
    const now = Date.now();
    // Der Schlüssel bleibt im Klartext nur, bis Weltwerk ihn gespeichert hat (für „Persönlichen Link kopieren“).
    this.sql.exec('INSERT INTO spieler (id, name, schluessel, erstellt, gesehen, gesperrt, offen) VALUES (?, ?, ?, ?, ?, 0, ?)', player, name, keyHash, now, now, key);
    await this.touch();
    this.tellGm();
    const out: JoinReply = { player, key, name };
    return json(out, 201);
  }

  /** Bilder, die weder gezeigt werden, in „Bisher gezeigt“ stehen noch Bild einer Figur sind, fallen weg – frisch hochgeladene erst später. */
  private prune(history: ShownItem[]): void {
    const keep = new Set(history.map((h) => h.image).filter((h): h is string => h !== null));
    for (const r of this.sql.exec<{ h: string | null }>("SELECT json_extract(daten, '$.img.v') AS h FROM figur").toArray()) {
      if (typeof r.h === 'string' && isImageHash(r.h)) keep.add(r.h);
    }
    const list = [...keep];
    const old = Date.now() - FRESH_MS;
    if (list.length === 0) this.sql.exec('DELETE FROM bild WHERE am < ?', old);
    else this.sql.exec(`DELETE FROM bild WHERE am < ? AND hash NOT IN (${list.map(() => '?').join(',')})`, old, ...list);
  }

  private async image(request: Request, meta: Meta, hash: string): Promise<Response> {
    if (request.method === 'PUT') {
      // Hochladen dürfen der Spielleiter und persönliche Spieler (Bild ihrer Figur), nicht Gäste mit dem Code.
      const uploader: Who | null = (await this.isGm(request, meta)) ? { role: 'sl' } : await this.player(request).then((p) => (p ? { role: 'player', id: p.id } : null));
      if (!uploader) return json({ fehler: 'Nicht berechtigt.' }, 403);
      const type = request.headers.get('Content-Type') ?? '';
      if (!/^image\/(jpeg|png|webp|gif)$/.test(type)) return json({ fehler: 'Nur Bilder.' }, 415);
      const data = await request.arrayBuffer();
      if (data.byteLength === 0 || data.byteLength > IMAGE_LIMIT) return json({ fehler: 'Das Bild ist zu groß.' }, 413);
      if ((await sha256(data)) !== hash) return json({ fehler: 'Das Bild kam beschädigt an.' }, 400);
      if (this.sql.exec('SELECT 1 FROM bild WHERE hash = ?', hash).toArray().length > 0) {
        this.sql.exec('UPDATE bild SET am = ? WHERE hash = ?', Date.now(), hash);
        return json({ ok: true }, 201);
      }
      this.prune((await this.shown()).history);
      const slImages = this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM bild WHERE von IS NULL').one().n;
      const playerLoose =
        uploader.role === 'player'
          ? this.sql
              .exec<{ n: number }>(
                "SELECT COUNT(*) AS n FROM bild WHERE von = ? AND hash NOT IN (SELECT json_extract(daten, '$.img.v') FROM figur WHERE json_extract(daten, '$.img.v') IS NOT NULL)",
                uploader.id,
              )
              .one().n
          : 0;
      if (!mayStoreImage(uploader, { slImages, playerLoose }, IMAGE_COUNT_LIMIT)) {
        return uploader.role === 'sl'
          ? json({ fehler: 'Der Tisch hat gerade zu viele Bilder. Leere „Bisher gezeigt“ und versuche es noch einmal.' }, 507)
          : json({ fehler: 'Gerade zu viele Bilder auf einmal. Bitte in ein paar Minuten noch einmal.' }, 429);
      }
      this.sql.exec('INSERT OR REPLACE INTO bild (hash, typ, daten, am, von) VALUES (?, ?, ?, ?, ?)', hash, type, data, Date.now(), uploader.role === 'player' ? uploader.id : null);
      await this.touch();
      return json({ ok: true }, 201);
    }
    const gm = await this.isGm(request, meta);
    const mine = !gm && (await this.player(request)) !== null;
    if (!gm && !mine && !(await this.isGuest(request, meta))) return reply(null, 403);
    const row = this.sql.exec<{ typ: string; daten: ArrayBuffer }>('SELECT typ, daten FROM bild WHERE hash = ?', hash).toArray()[0];
    // „Fehlt“ heißt für Hochladende nur „noch hochladen“ – 204, damit kein Fehler in der Konsole steht.
    if (!row) return (gm || mine) && request.method === 'HEAD' ? reply(null, 204) : reply(null, 404);
    const headers = { 'Content-Type': row.typ, 'Cache-Control': 'private, max-age=31536000, immutable' };
    return reply(request.method === 'HEAD' ? null : row.daten, 200, headers);
  }

  /**
   * Ein Stück des Regelwerks. PUT/HEAD nur der Spielleiter (HEAD: 200 liegt schon – frischt die Frist auf –, 204
   * fehlt); GET der Spielleiter und persönliche Spieler, diese nur Stücke der gültigen Freigabe.
   */
  private async rulesBlob(request: Request, meta: Meta, hash: string): Promise<Response> {
    const gm = await this.isGm(request, meta);
    if (request.method === 'PUT') {
      if (!gm) return json({ fehler: 'Nicht berechtigt.' }, 403);
      // Erst die angekündigte Größe prüfen, dann lesen.
      if (Number(request.headers.get('Content-Length') ?? '0') > RULES_BLOB_MAX) return json({ fehler: rulesUploadError('size').text }, 413);
      const data = new Uint8Array(await request.arrayBuffer());
      const now = Date.now();
      this.dropRules(rulesBlobsToDrop(this.rulesRows(), await this.rules(), now));
      const check = mayStoreRulesBlob(this.rulesRows(), { hash, type: request.headers.get('Content-Type') ?? '', data });
      if (!check.ok) {
        const e = rulesUploadError(check.reason);
        return json({ fehler: e.text }, e.status);
      }
      if ((await sha256(data)) !== hash) return json({ fehler: 'Das Stück kam beschädigt an.' }, 400);
      if (check.exists) this.sql.exec('UPDATE regel SET am = ? WHERE hash = ?', now, hash);
      else this.sql.exec('INSERT INTO regel (hash, daten, am) VALUES (?, ?, ?)', hash, data, now);
      await this.touch();
      await this.markSl();
      return json({ ok: true }, 201);
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return json({ fehler: 'Unbekannte Adresse.' }, 404);
    if (request.method === 'HEAD') {
      if (!gm) return reply(null, 403);
      const known = this.sql.exec('SELECT 1 FROM regel WHERE hash = ?', hash).toArray().length > 0;
      if (!known) return reply(null, 204);
      // Wird gleich wieder freigegeben: nicht vorher wegräumen.
      this.sql.exec('UPDATE regel SET am = ? WHERE hash = ?', Date.now(), hash);
      return reply(null, 200, { 'Content-Type': 'application/gzip' });
    }
    const p = gm ? null : await this.player(request);
    const who: Who | null = gm ? { role: 'sl' } : p ? { role: 'player', id: p.id } : null;
    if (!mayReadRulesBlob(who, await this.rules(), hash)) return reply(null, 403);
    const row = this.sql.exec<{ daten: ArrayBuffer }>('SELECT daten FROM regel WHERE hash = ?', hash).toArray()[0];
    if (!row) return reply(null, 404);
    return reply(row.daten, 200, { 'Content-Type': 'application/gzip', 'Cache-Control': 'private, max-age=31536000, immutable' });
  }

  /** Gerät eintragen; ist der Tisch voll, macht das am längsten nicht gesehene, nicht verbundene Platz. */
  private admit(device: string, name: string, player: string | null): boolean {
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
    this.sql.exec('INSERT OR REPLACE INTO geraet (id, name, gesehen, spieler) VALUES (?, ?, ?, ?)', device, name, Date.now(), player);
    return true;
  }

  private async openSocket(request: Request, meta: Meta): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return json({ fehler: 'Nur Live-Verbindung.' }, 426);
    const q = new URL(request.url).searchParams;
    const role = q.get('rolle') === 'sl' ? 'sl' : 'spieler';
    let attachment: Attachment;
    const tags: string[] = [role];
    if (role === 'sl') {
      if (!(await this.isGm(request, meta))) return json({ fehler: 'Nicht berechtigt.' }, 403);
      attachment = { role, device: 'sl', name: 'Spielleitung', player: null };
      await this.touch();
      await this.markSl();
    } else {
      const device = q.get('geraet');
      if (!isToken(device, 8, 40)) return json({ fehler: 'Gerät unbekannt.' }, 400);
      if (q.has('p')) {
        const p = await this.player(request);
        if (!p) return json({ fehler: 'Dieser persönliche Link gilt nicht (mehr). Bitte deinen Spielleiter um einen neuen.' }, 403);
        // Das Gerät trägt seinen eigenen Namen („iPhone · Startbildschirm“), damit der Spielleiter Geräte unterscheiden kann.
        if (!this.admit(device, personalDeviceName(q.get('name'), p.name), p.id)) return json({ fehler: 'Am Tisch ist gerade kein Platz mehr.' }, 409);
        this.sql.exec('UPDATE spieler SET gesehen = ? WHERE id = ?', Date.now(), p.id);
        attachment = { role, device, name: p.name, player: p.id };
        tags.push(playerTag(p.id));
        await this.touch();
      } else {
        if (!(await this.isGuest(request, meta))) return json({ fehler: 'Der Einladungslink stimmt nicht (mehr).' }, 403);
        const name = (q.get('name') ?? '').trim().slice(0, 40) || 'Ohne Namen';
        if (!this.admit(device, name, null)) return json({ fehler: 'Am Tisch ist gerade kein Platz mehr.' }, 409);
        attachment = { role, device, name, player: null };
      }
    }
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server, tags);
    server.serializeAttachment(attachment);
    const { shown, history } = await this.shown();
    const who = this.whoOf(attachment);
    const hello = helloMessage({
      name: attachment.name,
      shown,
      history,
      now: Date.now(),
      player: attachment.player ? { id: attachment.player, name: attachment.name } : null,
      docs: who ? this.charMetaRows(who) : [],
      who: who ?? { role: 'player', id: '' },
      fieldSet: await this.fieldSet(),
      rules: await this.rules(),
      ...(who ? { group: { rev: this.groupRev(), players: this.seats() } } : {}),
    });
    this.send(server, hello);
    if (role === 'sl') this.send(server, this.players());
    else this.tellGm();
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    // „ping“ beantwortet Cloudflare selbst; alles andere ist eine Nachricht aus playerProtocol.
    if (typeof raw !== 'string') return;
    const a = ws.deserializeAttachment() as Attachment | null;
    if (!a || !(await this.meta())) return;
    this.tables();
    const msg = parseClientMessage(raw);
    if (!msg) return;
    const who = this.whoOf(a);

    if (msg.t === 'sync') {
      if (!who) return;
      for (const m of syncReply(msg.known, this.loadChars(who), who)) this.send(ws, m);
      if (msg.group === undefined) return;
      // Erst merken, dann antworten: Ab jetzt kommt auch jede Änderung hier an.
      ws.serializeAttachment({ ...a, group: true } satisfies Attachment);
      const group = groupReply(msg.group, this.loadChar(GROUP_DOC));
      if (group) this.send(ws, group);
      return;
    }
    if (msg.t === 'push') {
      await this.push(ws, msg, who);
      return;
    }
    if (who?.role !== 'sl') return;
    if (msg.t === 'stored') {
      await this.markSl();
      if (Object.keys(msg.revs).length) {
        const next = recordStored(await this.slAcked(), msg.revs, this.charRevs());
        await this.ctx.storage.put(SL_ACKED, next);
      }
      // Weltwerk hat diese Schlüssel gespeichert: hier gilt wieder nur die Prüfsumme.
      for (const id of msg.keys ?? []) this.sql.exec('UPDATE spieler SET offen = NULL WHERE id = ? AND offen IS NOT NULL', id);
      return;
    }
    if (msg.t === 'fieldSet') {
      if (msg.fieldSet && jsonBytes(msg.fieldSet) > FIELDSET_LIMIT) return;
      await this.ctx.storage.put(FIELD_SET, msg.fieldSet);
      this.broadcast({ t: 'fieldSet', fieldSet: msg.fieldSet });
      return;
    }
    if (msg.t === 'rules') {
      await this.markSl();
      const r = acceptRelease(msg.rules, this.rulesRows(), Date.now());
      if (!r.ok) {
        // Nicht angenommen: Weltwerk lädt die fehlenden Stücke nach und schickt die Freigabe noch einmal.
        this.send(ws, { t: 'rules', rules: await this.rules() });
        return;
      }
      await this.ctx.storage.put(RULES, r.release);
      this.dropRules(r.drop);
      this.broadcast({ t: 'rules', rules: r.release });
    }
  }

  private async push(ws: WebSocket, msg: PushMessage, who: Who | null): Promise<void> {
    // Bremse je Verbindung: zu schnell → nicht annehmen (kein ack); das Gerät behält es im Ausgang und schickt es wieder.
    const taken = takeToken(this.buckets.get(ws), Date.now(), who?.role === 'sl' ? PUSH_RATE.sl : PUSH_RATE.player);
    this.buckets.set(ws, taken.bucket);
    if (!taken.ok) return;
    if (!who) {
      // Nur mit dem Einladungscode verbunden: darf keine Figur schreiben.
      this.send(ws, { t: 'refused', char: msg.char, paths: Object.keys(msg.e).sort(), reason: 'owner' });
      return;
    }
    const group = isGroup(msg.char);
    const stored = this.loadChar(msg.char);
    if (!group && !stored && who.role === 'sl' && msg.create && !(msg.owner && this.hasPlayer(msg.owner))) {
      this.send(ws, { t: 'refused', char: msg.char, paths: Object.keys(msg.e).sort(), reason: 'owner' });
      return;
    }
    const owned = who.role === 'player' && !stored ? this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM figur WHERE spieler = ?', who.id).one().n : 0;
    const result = acceptPush(stored, msg, who, Date.now(), owned);
    if (result.write && result.stored) {
      // Bremse je Tisch und Tag: darüber nichts schreiben und nichts bestätigen (bleibt im Ausgang der Geräte).
      if (!(await this.countWrite())) return;
      this.saveChar(result.stored);
    }
    if (result.ack) this.send(ws, result.ack);
    if (result.refused) this.send(ws, result.refused);
    if (group) {
      if (result.lost) this.spreadGroup(result.lost, 'sl');
      if (result.broadcast) this.spreadGroup(result.broadcast);
      return;
    }
    if (result.lost) this.broadcast(result.lost, 'sl');
    if (result.broadcast) {
      this.spreadChar(result.broadcast);
      // Neue Figur oder neuer Name: „Spieler am Tisch“ auffrischen.
      if (!stored || 'name' in result.broadcast.e) this.tellGm();
    }
  }

  /** Einen geschriebenen Figuren-Stand zählen; false = für heute ist die Grenze des Tisches erreicht. */
  private async countWrite(): Promise<boolean> {
    this.writes ??= (await this.ctx.storage.get<DayCount>(WRITES)) ?? null;
    const before = this.writes;
    const r = countWrite(this.writes, Date.now());
    this.writes = r.count;
    if (!r.ok) return false;
    if (!before || before.day !== r.count.day || r.count.n % WRITES_SAVE_EVERY === 0) await this.ctx.storage.put(WRITES, r.count);
    return true;
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    const a = ws.deserializeAttachment() as Attachment | null;
    if (a?.role !== 'spieler' || !(await this.meta())) return;
    this.tables();
    const now = Date.now();
    this.sql.exec('UPDATE geraet SET gesehen = ? WHERE id = ?', now, a.device);
    if (a.player) this.sql.exec('UPDATE spieler SET gesehen = ? WHERE id = ?', now, a.player);
    this.tellGm(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }
}

/**
 * Verbindung einer Kampagne zu ihrem Tisch beim Dienst: Spieler sehen, Bilder zeigen und ausblenden.
 *
 * Die Angaben (Adresse, Tisch, Schlüssel) liegen als Einstellung „players“ in der Kampagnendatei – nie im Repository.
 * Ohne Einrichtung tut diese Datei nichts und baut keine Verbindung auf.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { isToken, parseServerMessage, type NewCode, type NewTable, type PlayerDevice, type ShownItem } from '../domain/playerProtocol';
import { fitWithin, normalizeServiceUrl, revivePlayerLink, reviveShownFor, type PlayerLinkConfig, type ShownFor } from '../domain/playerShare';
import { reconnectDelay, SILENCE_MS } from '../domain/playerSession';
import type { Workspace } from '../storage/workspace';

const SETTING = 'players';
const SHOWN_SETTING = 'playersShown';

export type LinkStatus = 'off' | 'connecting' | 'online' | 'offline' | 'refused';

export interface LinkState {
  config: PlayerLinkConfig | null;
  status: LinkStatus;
  players: PlayerDevice[];
  shown: ShownItem | null;
  history: ShownItem[];
  /** Was Weltwerk zuletzt gezeigt hat (Seite + Kennung) – „Wird gezeigt“ gilt nur, solange genau das noch steht. */
  shownFor: ShownFor | null;
  /** Läuft gerade ein Zeigen (Bild wird verkleinert und hochgeladen)? */
  busy: boolean;
}

const EMPTY: LinkState = { config: null, status: 'off', players: [], shown: null, history: [], shownFor: null, busy: false };

const UNREACHABLE = 'Der Dienst ist gerade nicht erreichbar. Ist das Internet da?';

async function sha256(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Bild verkleinern (höchstens 1600 Pixel) und als JPEG fassen; durchsichtige Stellen werden dunkel wie die App. */
async function prepareImage(src: string): Promise<Blob> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = src;
  try {
    await img.decode();
  } catch {
    throw new Error('Das Bild ließ sich nicht lesen.');
  }
  // Ein SVG ohne eigene Größe bekommt eine feste.
  const w = img.naturalWidth || 1200;
  const h = img.naturalHeight || 1200;
  const size = fitWithin(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('Das Bild ließ sich nicht vorbereiten.');
  g.fillStyle = '#16171a';
  g.fillRect(0, 0, size.width, size.height);
  try {
    g.drawImage(img, 0, 0, size.width, size.height);
    for (const quality of [0.86, 0.72, 0.6]) {
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality));
      if (blob && blob.size <= 1_500_000) return blob;
    }
  } catch {
    throw new Error('Das Bild ließ sich nicht vorbereiten.');
  }
  throw new Error('Das Bild ist zu groß zum Zeigen.');
}

/** fetch mit deutscher Meldung, wenn gar keine Antwort kommt. */
async function call(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new Error(UNREACHABLE);
  }
}

async function failText(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { fehler?: unknown };
    if (typeof body.fehler === 'string') return body.fehler;
  } catch {
    // kein Text vom Dienst
  }
  return `Der Dienst antwortet nicht wie erwartet (Fehler ${res.status}).`;
}

export class PlayerLink {
  private state: LinkState = EMPTY;
  private listeners = new Set<() => void>();
  private socket: WebSocket | null = null;
  private timer = 0;
  private ping = 0;
  private attempt = 0;
  private lastPong = 0;
  private running = false;
  private loaded = false;

  constructor(private ws: Workspace) {}

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  get = (): LinkState => this.state;

  private set(patch: Partial<LinkState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  /** Verbindung halten (wird beim Öffnen der Kampagne gerufen; mehrfach unschädlich). */
  start(): void {
    if (this.running) return;
    this.running = true;
    if (this.loaded) this.connect();
    else void this.load();
  }

  /** Verbindung beenden (Kampagne geschlossen). Angaben bleiben gespeichert. */
  stop(): void {
    this.running = false;
    this.close();
  }

  private async load(): Promise<void> {
    try {
      const raw = await this.ws.store.loadSetting(SETTING);
      const config = revivePlayerLink(raw ? (JSON.parse(raw) as unknown) : null);
      const rawShown = await this.ws.store.loadSetting(SHOWN_SETTING);
      const shownFor = reviveShownFor(rawShown ? (JSON.parse(rawShown) as unknown) : null);
      this.loaded = true;
      if (config) {
        this.set({ config, shownFor });
        this.connect();
      }
    } catch {
      // Ohne lesbare Angaben bleibt die Verbindung einfach aus.
      this.loaded = true;
    }
  }

  private async saveConfig(config: PlayerLinkConfig | null): Promise<void> {
    await this.ws.store.saveSetting(SETTING, JSON.stringify(config));
  }

  private async saveShownFor(shownFor: ShownFor | null): Promise<void> {
    this.set({ shownFor });
    try {
      await this.ws.store.saveSetting(SHOWN_SETTING, JSON.stringify(shownFor));
    } catch {
      // Nur Bequemlichkeit (Gold am Knopf nach einem Neustart).
    }
  }

  /** Alten Tisch beim Dienst löschen; gelingt das nicht (offline), bleibt er bis zum Selbstlöschen nach 60 Tagen. */
  private async dissolve(cfg: PlayerLinkConfig): Promise<boolean> {
    try {
      const res = await fetch(`${cfg.url}/api/t/${cfg.table}/aufloesen`, { method: 'POST', headers: { Authorization: `Bearer ${cfg.key}` } });
      return res.ok || res.status === 404;
    } catch {
      return false;
    }
  }

  /** Neuen Tisch beim Dienst anlegen und sofort verbinden. Ein alter Tisch wird dabei aufgelöst. */
  async setUp(rawUrl: string): Promise<{ oldKept: boolean }> {
    const url = normalizeServiceUrl(rawUrl);
    if (!url) throw new Error('Das ist keine gültige Adresse. Sie beginnt mit https://');
    const res = await call(`${url}/api/tische`, { method: 'POST' }).catch(() => {
      throw new Error('Unter dieser Adresse ist kein Dienst erreichbar.');
    });
    if (!res.ok) throw new Error(res.status === 404 ? 'Unter dieser Adresse läuft kein Weltwerk-Dienst.' : await failText(res));
    let t: NewTable;
    try {
      t = (await res.json()) as NewTable;
    } catch {
      throw new Error('Unter dieser Adresse läuft kein Weltwerk-Dienst.');
    }
    if (!isToken(t.table) || !isToken(t.key, 10, 80) || !isToken(t.code, 6, 40)) throw new Error('Unter dieser Adresse läuft kein Weltwerk-Dienst.');
    const old = this.state.config;
    const config: PlayerLinkConfig = { url, table: t.table, key: t.key, code: t.code };
    await this.saveConfig(config);
    const oldKept = old ? !(await this.dissolve(old)) : false;
    this.close();
    this.set({ ...EMPTY, config });
    await this.saveShownFor(null);
    this.connect();
    return { oldKept };
  }

  /** Verbindung lösen: der Tisch wird beim Dienst gelöscht, Weltwerk vergisst ihn. */
  async forget(): Promise<{ oldKept: boolean }> {
    const old = this.state.config;
    const oldKept = old ? !(await this.dissolve(old)) : false;
    await this.saveConfig(null);
    this.close();
    this.set(EMPTY);
    await this.saveShownFor(null);
    return { oldKept };
  }

  /** Neuer Einladungscode: alle Spieler werden getrennt und brauchen den neuen Link. */
  async newCode(): Promise<void> {
    const cfg = this.state.config;
    if (!cfg) return;
    const res = await this.post('neuer-code');
    const body = (await res.json().catch(() => null)) as NewCode | null;
    if (!body || !isToken(body.code, 6, 40)) throw new Error('Der Dienst hat keinen neuen Code geliefert.');
    const config = { ...cfg, code: body.code };
    await this.saveConfig(config);
    this.set({ config });
  }

  private close(): void {
    window.clearTimeout(this.timer);
    window.clearInterval(this.ping);
    const s = this.socket;
    this.socket = null;
    if (s) {
      s.onclose = null;
      s.onmessage = null;
      s.close();
    }
  }

  private connect(): void {
    const cfg = this.state.config;
    if (!cfg || !this.running) return;
    this.close();
    this.set({ status: 'connecting' });
    const q = new URLSearchParams({ rolle: 'sl', k: cfg.key });
    let s: WebSocket;
    try {
      s = new WebSocket(`${cfg.url.replace(/^http/, 'ws')}/api/t/${cfg.table}/ws?${q.toString()}`);
    } catch {
      this.retry();
      return;
    }
    this.socket = s;
    s.onopen = () => {
      this.attempt = 0;
      this.lastPong = Date.now();
      this.set({ status: 'online' });
      this.ping = window.setInterval(() => {
        // Keine Antwort mehr (Rechner schlief, Funkloch): Verbindung ist tot, neu aufbauen.
        if (Date.now() - this.lastPong > SILENCE_MS) {
          this.reconnect();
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
      if (m.t === 'players') this.set({ players: m.players });
      else if (m.t === 'bye') {
        // Der Tisch wurde aufgelöst (etwa von einem zweiten Rechner aus).
        this.close();
        this.set({ status: 'refused' });
      } else this.set({ shown: m.shown, history: m.history });
    };
    s.onclose = () => {
      window.clearInterval(this.ping);
      if (this.socket !== s) return;
      this.socket = null;
      // Abgewiesen (Schlüssel falsch, Tisch weg) zeigt sich als sofortiges Schließen; dann kurz nachfragen.
      void fetch(`${cfg.url}/api/t/${cfg.table}/pruefen`, { headers: { Authorization: `Bearer ${cfg.key}` } }).then(
        (r) => {
          if (r.status === 403 || r.status === 404) this.set({ status: 'refused' });
          else this.retry();
        },
        () => this.retry(),
      );
    };
  }

  private retry(): void {
    if (!this.running || !this.state.config) return;
    this.set({ status: 'offline' });
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.connect(), reconnectDelay(this.attempt++));
  }

  /** Gleich neu verbinden (etwa nach dem Aufwachen des Rechners). */
  reconnect(): void {
    this.attempt = 0;
    this.connect();
  }

  /** Lebt die Verbindung noch? Sonst sofort neu (beim Zurückkehren ins Fenster). */
  check(): void {
    const s = this.state.status;
    if (s === 'offline' || s === 'connecting' || (s === 'online' && Date.now() - this.lastPong > SILENCE_MS)) this.reconnect();
  }

  private async post(path: string, body?: unknown): Promise<Response> {
    const cfg = this.state.config;
    if (!cfg) throw new Error('Noch kein Tisch für Spieler eingerichtet.');
    const res = await call(`${cfg.url}/api/t/${cfg.table}/${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
    if (!res.ok) throw new Error(await failText(res));
    return res;
  }

  /** Titel und (wahlweise) Bild auf alle Geräte. `imageSrc`: Adresse des Bildes in Weltwerk. */
  async show(pageId: string, title: string, imageSrc: string | null): Promise<void> {
    const cfg = this.state.config;
    if (!cfg) throw new Error('Noch kein Tisch für Spieler eingerichtet.');
    if (this.state.busy) return;
    this.set({ busy: true });
    try {
      let image: string | null = null;
      if (imageSrc) {
        const blob = await prepareImage(imageSrc);
        const data = await blob.arrayBuffer();
        image = await sha256(data);
        const at = `${cfg.url}/api/t/${cfg.table}/bild/${image}`;
        const auth = { Authorization: `Bearer ${cfg.key}` };
        const head = await call(at, { method: 'HEAD', headers: auth });
        if (head.status !== 200) {
          const put = await call(at, { method: 'PUT', headers: { ...auth, 'Content-Type': 'image/jpeg' }, body: data });
          if (!put.ok) throw new Error(await failText(put));
        }
      }
      const res = await this.post('zeigen', { title, image });
      const body = (await res.json().catch(() => null)) as { shown?: ShownItem } | null;
      if (body?.shown) {
        // Sofort richtig anzeigen, auch wenn die Live-Verbindung gerade hakt.
        this.set({ shown: body.shown });
        await this.saveShownFor({ page: pageId, id: body.shown.id });
      }
    } finally {
      this.set({ busy: false });
    }
  }

  async hide(): Promise<void> {
    await this.post('ausblenden');
    this.set({ shown: null });
  }

  async clearHistory(): Promise<void> {
    await this.post('verlauf-leeren');
  }

  async disconnectDevice(device: string): Promise<void> {
    await this.post('geraet-trennen', { device });
  }
}

const links = new WeakMap<Workspace, PlayerLink>();

export function playerLinkFor(ws: Workspace): PlayerLink {
  let link = links.get(ws);
  if (!link) {
    link = new PlayerLink(ws);
    links.set(ws, link);
  }
  return link;
}

/** Hält die Verbindung, solange die Kampagne offen ist (einmal im Rahmen der App aufrufen). */
export function useKeepPlayerLink(ws: Workspace): void {
  useEffect(() => {
    const link = playerLinkFor(ws);
    link.start();
    const wake = () => {
      if (document.visibilityState === 'visible') link.check();
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => {
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      link.stop();
    };
  }, [ws]);
}

export function usePlayerLink(ws: Workspace): { link: PlayerLink; state: LinkState } {
  const link = playerLinkFor(ws);
  const state = useSyncExternalStore(link.subscribe, link.get);
  return { link, state };
}

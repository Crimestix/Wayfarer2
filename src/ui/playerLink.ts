/**
 * Verbindung einer Kampagne zu ihrem Tisch beim Dienst: Spieler sehen, Bilder zeigen und ausblenden.
 *
 * Die Angaben (Adresse, Tisch, Schlüssel) liegen als Einstellung „players“ in der Kampagnendatei – nie im Repository.
 * Ohne Einrichtung tut diese Datei nichts und baut keine Verbindung auf.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { parseServerMessage, type NewTable, type PlayerDevice, type ShownItem } from '../domain/playerProtocol';
import { fitWithin, normalizeServiceUrl, revivePlayerLink, type PlayerLinkConfig } from '../domain/playerShare';
import { reconnectDelay } from '../domain/playerSession';
import type { Workspace } from '../storage/workspace';

const SETTING = 'players';

export type LinkStatus = 'off' | 'connecting' | 'online' | 'offline' | 'refused';

export interface LinkState {
  config: PlayerLinkConfig | null;
  status: LinkStatus;
  players: PlayerDevice[];
  shown: ShownItem | null;
  history: ShownItem[];
  /** Seite, deren Bild Weltwerk zuletzt gezeigt hat (nur hier bekannt, nicht beim Dienst). */
  shownPage: string | null;
  /** Läuft gerade ein Zeigen (Bild wird verkleinert und hochgeladen)? */
  busy: boolean;
}

const EMPTY: LinkState = { config: null, status: 'off', players: [], shown: null, history: [], shownPage: null, busy: false };

async function sha256(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Bild verkleinern (höchstens 1600 Pixel) und als JPEG fassen; durchsichtige Stellen werden dunkel wie die App. */
async function prepareImage(src: string): Promise<Blob> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = src;
  await img.decode();
  const size = fitWithin(img.naturalWidth, img.naturalHeight);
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
    if (blob && blob.size <= 1_500_000) return blob;
  }
  throw new Error('Das Bild ist zu groß zum Zeigen.');
}

async function failText(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { fehler?: unknown };
    if (typeof body.fehler === 'string') return body.fehler;
  } catch {
    // kein Text vom Dienst
  }
  return `Der Dienst antwortet nicht wie erwartet (${res.status}).`;
}

export class PlayerLink {
  private state: LinkState = EMPTY;
  private listeners = new Set<() => void>();
  private socket: WebSocket | null = null;
  private timer = 0;
  private ping = 0;
  private attempt = 0;
  private stopped = false;

  constructor(private ws: Workspace) {
    void this.load();
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  get = (): LinkState => this.state;

  private set(patch: Partial<LinkState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  private async load(): Promise<void> {
    try {
      const raw = await this.ws.store.loadSetting(SETTING);
      const config = revivePlayerLink(raw ? (JSON.parse(raw) as unknown) : null);
      if (config && !this.stopped) {
        this.set({ config });
        this.connect();
      }
    } catch {
      // Ohne lesbare Angaben bleibt die Verbindung einfach aus.
    }
  }

  /** Neuen Tisch beim Dienst anlegen und sofort verbinden. */
  async setUp(rawUrl: string): Promise<void> {
    const url = normalizeServiceUrl(rawUrl);
    if (!url) throw new Error('Das ist keine Adresse (sie beginnt mit https://).');
    let res: Response;
    try {
      res = await fetch(`${url}/api/tische`, { method: 'POST' });
    } catch {
      throw new Error('Der Dienst ist unter dieser Adresse nicht erreichbar.');
    }
    if (!res.ok) throw new Error(await failText(res));
    const t = (await res.json()) as NewTable;
    const config: PlayerLinkConfig = { url, table: t.table, key: t.key, code: t.code };
    await this.ws.store.saveSetting(SETTING, JSON.stringify(config));
    this.close();
    this.set({ ...EMPTY, config });
    this.connect();
  }

  /** Verbindung lösen: Weltwerk vergisst den Tisch; alte Einladungslinks führen dann ins Leere. */
  async forget(): Promise<void> {
    await this.ws.store.saveSetting(SETTING, JSON.stringify(null));
    this.close();
    this.set(EMPTY);
  }

  private close(): void {
    window.clearTimeout(this.timer);
    window.clearInterval(this.ping);
    const s = this.socket;
    this.socket = null;
    if (s) {
      s.onclose = null;
      s.close();
    }
  }

  stop(): void {
    this.stopped = true;
    this.close();
  }

  private connect(): void {
    const cfg = this.state.config;
    if (!cfg || this.stopped) return;
    this.close();
    this.set({ status: 'connecting' });
    const q = new URLSearchParams({ rolle: 'sl', k: cfg.key });
    const s = new WebSocket(`${cfg.url.replace(/^http/, 'ws')}/api/t/${cfg.table}/ws?${q.toString()}`);
    this.socket = s;
    s.onopen = () => {
      this.attempt = 0;
      this.set({ status: 'online' });
      this.ping = window.setInterval(() => s.readyState === WebSocket.OPEN && s.send('ping'), 25_000);
    };
    s.onmessage = (e) => {
      if (typeof e.data !== 'string' || e.data === 'pong') return;
      const m = parseServerMessage(e.data);
      if (!m) return;
      if (m.t === 'players') this.set({ players: m.players });
      else this.set({ shown: m.shown, history: m.history, shownPage: m.shown ? this.state.shownPage : null });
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
    if (this.stopped || !this.state.config) return;
    this.set({ status: 'offline' });
    this.timer = window.setTimeout(() => this.connect(), reconnectDelay(this.attempt++));
  }

  /** Gleich neu verbinden (etwa nach dem Aufwachen des Rechners). */
  reconnect(): void {
    this.attempt = 0;
    this.connect();
  }

  private async post(path: string, body?: unknown): Promise<void> {
    const cfg = this.state.config;
    if (!cfg) throw new Error('Noch kein Tisch für Spieler eingerichtet.');
    const res = await fetch(`${cfg.url}/api/t/${cfg.table}/${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
    if (!res.ok) throw new Error(await failText(res));
  }

  /** Titel und (wahlweise) Bild auf alle Geräte. `imageSrc`: Adresse des Bildes in Weltwerk. */
  async show(pageId: string, title: string, imageSrc: string | null): Promise<void> {
    const cfg = this.state.config;
    if (!cfg) throw new Error('Noch kein Tisch für Spieler eingerichtet.');
    this.set({ busy: true });
    try {
      let image: string | null = null;
      if (imageSrc) {
        const blob = await prepareImage(imageSrc);
        const data = await blob.arrayBuffer();
        image = await sha256(data);
        const at = `${cfg.url}/api/t/${cfg.table}/bild/${image}`;
        const auth = { Authorization: `Bearer ${cfg.key}` };
        const head = await fetch(at, { method: 'HEAD', headers: auth });
        if (!head.ok) {
          const put = await fetch(at, { method: 'PUT', headers: { ...auth, 'Content-Type': 'image/jpeg' }, body: data });
          if (!put.ok) throw new Error(await failText(put));
        }
      }
      await this.post('zeigen', { title, image });
      this.set({ shownPage: pageId });
    } catch (e) {
      if (e instanceof TypeError) throw new Error('Der Dienst ist gerade nicht erreichbar.');
      throw e;
    } finally {
      this.set({ busy: false });
    }
  }

  hide(): Promise<void> {
    return this.post('ausblenden');
  }

  clearHistory(): Promise<void> {
    return this.post('verlauf-leeren');
  }

  removeDevice(device: string): Promise<void> {
    return this.post('geraet-entfernen', { device });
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
    const wake = () => {
      const s = link.get().status;
      if (document.visibilityState === 'visible' && (s === 'offline' || s === 'connecting')) link.reconnect();
    };
    document.addEventListener('visibilitychange', wake);
    return () => {
      document.removeEventListener('visibilitychange', wake);
      link.stop();
      links.delete(ws);
    };
  }, [ws]);
}

export function usePlayerLink(ws: Workspace): { link: PlayerLink; state: LinkState } {
  const link = playerLinkFor(ws);
  const state = useSyncExternalStore(link.subscribe, link.get);
  return { link, state };
}

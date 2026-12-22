/**
 * Verbindung einer Kampagne zu ihrem Tisch beim Dienst: Spieler sehen, Bilder zeigen und ausblenden – und die Figuren
 * der Spieler als Seiten im Bereich „Gruppe“ führen.
 *
 * Figuren (siehe domain/charPage, domain/charLink):
 * - Beim Verbinden meldet Weltwerk, welche Stände es kennt (`sync`); der Dienst schickt alles Neuere. Eingehendes kommt
 *   zuerst in die Seite und wird gespeichert, erst dann bestätigt Weltwerk es (`stored`). Steht die Schreibmarke gerade
 *   in einem Eingabefeld, wartet es, bis sie es verlässt – kein halb getippter Wert geht verloren.
 * - Ändert der Spielleiter Titel oder Werte-Block einer Figuren-Seite (oder den Bogen im Baustein), wird daraus ein
 *   Eintrag mit Stempel im Ausgang der Seite – gespeichert in der Kampagne, bis der Dienst ihn bestätigt (`ack`).
 * - Die Feldliste „Spielerfigur“ geht beim Verbinden (und nach jeder Änderung) als Bogen hinaus.
 * - Bevor ein Tisch gelöscht wird, holt Weltwerk alle Figuren ab und speichert sie; gelingt das nicht, bleibt er.
 *
 * Die Gruppe (gemeinsames Inventar, Quests, Notizen; siehe domain/groupPage, docs/gruppe.md) läuft denselben Weg auf ihrer
 * eigenen Seite, aber nur, wenn der Dienst sie in hello ankündigt.
 *
 * Die Angaben (Adresse, Tisch, Schlüssel) liegen als Einstellung „players“ in der Kampagnendatei – nie im Repository.
 * Ohne Einrichtung baut diese Datei keine Verbindung auf.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { inlineBlock, replaceInlineBlockInPage } from '../domain/blocks';
import { jsonBytes, stampClock, stampsOf, type CharEntries, type Stamp, type StampClock } from '../domain/charDoc';
import { charPages, dropFromOutbox, knownRevs, missingCharImages, nextRootOrder, ownCharBlock, ownerName, pendingPushes, unsecuredChars, withCharImage, withLost } from '../domain/charLink';
import { ackOutbox, applyCharToPage, characterFieldSet, charPageId, commitLocalEntries, ensureCharPage, pageChangeEntries, refreshDerivedStats, sheetFieldSet, statsBlockId, type DeriveValues } from '../domain/charPage';
import { characterDerived } from '../domain/campaignRules';
import { ackGroup, applyGroup, commitGroup, GROUP_BLOCK_ID, GROUP_PAGE_ID, groupHello, groupLost, groupPushes, groupRevAt, groupTextJoins, isGroupPageId, keepGroupNewest, newGroupPage, ownGroupBlock, refuseGroup, withGroupBlock, type GroupBlock } from '../domain/groupPage';
import {
  FIELDSET_LIMIT,
  GROUP_DOC,
  isImageHash,
  isToken,
  parseServerMessage,
  type AckMessage,
  type CharMessage,
  type ClientMessage,
  type LostMessage,
  type NewCode,
  type NewPlayerKey,
  type NewTable,
  type PlayerAccount,
  type PlayerDevice,
  type RefusedMessage,
  type RulesRelease,
  type ShownItem,
} from '../domain/playerProtocol';
import { fitWithin, normalizeServiceUrl, personalLink, revivePlayerLink, reviveShownFor, type PlayerLinkConfig, type ShownFor } from '../domain/playerShare';
import { reconnectDelay, SILENCE_MS } from '../domain/playerSession';
import { buildRulesPackage, RULES_BLOB_LIMIT, RULES_BLOB_TYPE, withChunkHashes, type RulesBuild, type RulesLookup } from '../domain/rulesPackage';
import { autoReleaseIn, makeRelease, releaseState, reviveSavedRules, rulesPagesOf, samePages, type ReleaseState, type SavedRules } from '../domain/rulesRelease';
import { stampChanges, type CharChanges } from '../domain/sheet';
import { restore } from '../domain/tree';
import type { Page } from '../domain/types';
import { fieldSetsOf } from '../editor/fieldSets';
import { flushEditors, reloadEditors } from '../editor/flush';
import { writeInlineBlock } from '../editor/inlineWrite';
import type { Workspace } from '../storage/workspace';
import { campaignRulesOf } from './campaignRulesOf';

/** Name des Spielleiters in den Buchungen der Gruppe. */
export const GROUP_WHO = 'Spielleitung';

const SETTING = 'players';
const SHOWN_SETTING = 'playersShown';
/** Persönliche Schlüssel, die Weltwerk ausgegeben hat (Spieler → Schlüssel) – nur in der Kampagnendatei. */
const KEYS_SETTING = 'playersKeys';
/** Bilder der Figuren: Prüfsumme beim Dienst → Datei im Kampagnenordner. */
const IMAGES_SETTING = 'playersImages';
/** Letzte Freigabe des Regelwerks (Fingerabdruck + Freigabe) – für „Regelwerk geändert – neu freigeben“. */
const RULES_SETTING = 'playersRules';
/** „Änderungen am Regelwerk von selbst an die Spieler geben“ (Vorgabe aus). */
const RULES_AUTO_SETTING = 'playersRulesAuto';
/** So lange nach der letzten Änderung wird geprüft, ob das Regelwerk noch das freigegebene ist (nie beim Tippen). */
const RULES_CHECK_MS = 2500;

export type LinkStatus = 'off' | 'connecting' | 'online' | 'offline' | 'refused';

export interface LinkState {
  config: PlayerLinkConfig | null;
  status: LinkStatus;
  players: PlayerDevice[];
  /** Spieler mit Geräten und Figuren (leer bei einem alten Dienst). */
  accounts: PlayerAccount[];
  shown: ShownItem | null;
  history: ShownItem[];
  /** Was Weltwerk zuletzt gezeigt hat (Seite + Kennung) – „Wird gezeigt“ gilt nur, solange genau das noch steht. */
  shownFor: ShownFor | null;
  /** Läuft gerade ein Zeigen (Bild wird verkleinert und hochgeladen)? */
  busy: boolean;
  /** Persönliche Schlüssel, die Weltwerk kennt (für „Persönlichen Link kopieren“). */
  keys: Record<string, string>;
  /** Bilder der Figuren im Kampagnenordner (Prüfsumme → Datei). */
  images: Record<string, string>;
  /** Letzter Hinweis zu den Figuren (abgelehnt, nicht speicherbar …); null = alles gut. */
  problem: string | null;
  /** Freigegebenes Regelwerk laut Dienst; null = keines; undefined = unbekannt (noch kein hello, alter Dienst). */
  rules?: RulesRelease | null;
  /** Was Weltwerk zuletzt freigegeben hat (in der Kampagne gemerkt). */
  savedRules: SavedRules | null;
  /** Freigabe läuft: was gerade geschieht („Packe …“, „Lade 2 von 3 …“); null = nichts. */
  releasing: string | null;
  /** Fingerabdruck des Regelwerks, wie es jetzt auf den Seiten steht; null = noch nicht geprüft oder nie freigegeben. */
  rulesNow: string | null;
  /** Änderungen am Regelwerk von selbst an die Spieler geben? */
  rulesAuto: boolean;
  /** Warum die selbsttätige Freigabe nicht gelang; null = alles gut. */
  rulesProblem: string | null;
  /** Text der Gruppe (Pfad), an dem Spielleiter und Spieler zugleich schrieben – für den Hinweis im offenen Fenster. */
  groupJoined: string | null;
}

/** Stand der Freigabe gegenüber den Seiten, wie er jetzt ist (auch außerhalb des Fensters „Spieler am Tisch“). */
export const rulesStateOf = (s: LinkState): ReleaseState => releaseState(s.savedRules, s.rules, s.rulesNow);

const EMPTY: LinkState = { config: null, status: 'off', players: [], accounts: [], shown: null, history: [], shownFor: null, busy: false, keys: {}, images: {}, problem: null, savedRules: null, releasing: null, rulesNow: null, rulesAuto: false, rulesProblem: null, groupJoined: null };

const UNREACHABLE = 'Der Dienst ist gerade nicht erreichbar. Ist das Internet da?';
const NOT_SECURED =
  'Figuren und Gruppe der Spieler ließen sich gerade nicht vollständig abholen. Der Tisch bleibt deshalb bestehen – sonst ginge etwas verloren. Ist das Internet da? Versuche es gleich noch einmal.';
/** Der alte Tisch ließ sich nicht löschen: Weltwerk bleibt bei ihm (sonst schrieben die Spieler ins Leere). */
const NOT_DISSOLVED =
  'Der bisherige Tisch ließ sich gerade nicht löschen (ein Spieler hat eben noch etwas geändert, oder das Netz hakte). Weltwerk bleibt deshalb bei ihm, die Spieler auch. Versuche es gleich noch einmal.';
const REFUSED_TEXT: Record<RefusedMessage['reason'], string> = {
  owner: 'Der Dienst hat eine Änderung an einer Figur nicht angenommen (fremde Figur).',
  size: 'Eine Figur ist zu groß für den Dienst geworden; die letzte Änderung blieb nur in Weltwerk.',
  limit: 'Der Spieler hat schon die meisten erlaubten Figuren.',
  missing: 'Diese Figur kennt der Dienst nicht (mehr). Deine Änderungen bleiben in Weltwerk.',
  level: 'Der Dienst hat eine Stufe nicht angenommen.',
};

async function sha256(data: ArrayBuffer | Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Text als gzip (CompressionStream – WebView2 und Safari ab 16.4). */
async function gzip(text: string): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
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

/** Bogen, Gruppe, Bausteine im Text und Seitentitel: Nur diese Felder kann Eingehendes unter den Händen ändern. */
const HOLDING = '.cs-sheet, .ww-block, .title-input';

/**
 * Tippt der Spielleiter gerade in einem Feld, das Eingehendes ändern könnte? Dann wartet es, bis er es verlässt.
 * Mitschrift, Suche und andere Felder halten nichts auf: Dort steht der Cursor oft den ganzen Abend.
 */
function typingNow(): boolean {
  const el = document.activeElement;
  if (!el?.closest(HOLDING)) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly;
  if (el instanceof HTMLSelectElement) return true;
  if (el instanceof HTMLInputElement) return !el.readOnly && !['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'file', 'color'].includes(el.type);
  return false;
}

/** So lange gilt ein gesendeter, unbestätigter Ausgang als unterwegs. */
const INFLIGHT_MS = 30_000;

const sleep = (ms: number) => new Promise<void>((res) => window.setTimeout(res, ms));

const readJson = (raw: string | null): unknown => {
  try {
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
};

/** Text-Verzeichnis aus der Ablage (Spieler → Schlüssel, Prüfsumme → Datei). */
function stringMap(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) if (typeof v === 'string' && v !== '') out[k] = v;
  return out;
}

/** Was in der Warteschlange der Figuren steht (nacheinander, nie während getippt wird). */
type Incoming = CharMessage | AckMessage | RefusedMessage | LostMessage;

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

  /** Uhr des Spielleiters für Stempel (nach hello mit der Abweichung zur Dienstzeit). */
  private clock: StampClock = stampClock('sl', 0);
  /** hello vom Dienst schon da (sonst kennt der Dienst Figuren vielleicht gar nicht)? */
  private hello = false;
  /** Der Dienst kennt Figuren (neuer Dienst ab 0.1.18). */
  private charsKnown = false;
  /** Stand jeder Figur beim Dienst (aus hello, char, ack). */
  private serverRevs: Record<string, number> = {};
  /** Zuletzt gesehener Stand jeder Figuren-Seite – woran Änderungen des Spielleiters erkannt werden. */
  private snaps = new Map<string, Page>();
  private inbox: Incoming[] = [];
  private draining = false;
  private waitingForBlur = false;
  /** Gespeichert, aber dem Dienst noch nicht gemeldet (Figur → Stand). */
  private unsentStored: Record<string, number> = {};
  /** Zuletzt gesendeter Ausgang je Figur (nicht doppelt senden, solange kein ack kam – nach 30 s doch, falls die
   * Bremse des Dienstes ihn nicht angenommen hat). */
  private inflight = new Map<string, { key: string; at: number }>();
  /** Stand der Gruppe beim Dienst; null = er kennt sie nicht (alter Dienst, noch kein hello) – dann geht nichts über sie hinaus. */
  private groupServerRev: number | null = null;
  /** Gesendetes der Gruppe ohne Bestätigung: Pfad → Stempel, und wann zuletzt gesendet wurde. */
  private groupOnWay: { stamps: Record<string, Stamp>; at: number } = { stamps: {}, at: 0 };
  /** Zuletzt geschriebener Baustein der Gruppe: Sein Stand geht auf der Seite nie zurück. */
  private groupSeen: GroupBlock | null = null;
  private lastFieldSet: string | null = null;
  private captureTimer = 0;
  private mirrorTimer = 0;
  private unsubscribe: (() => void) | null = null;
  private fetchingImages = new Set<string>();
  /** Bilder, die der Dienst nicht (mehr) hat – nicht immer wieder versuchen, und kein Hindernis beim Löschen. */
  private goneImages = new Set<string>();
  /** Eine Figur kam nur zum Teil an: nach dem Abarbeiten den ganzen Stand holen. */
  private needsResync = false;
  /** Regelseiten bei der letzten Prüfung (gleiche Objekte = nichts geändert), wann sich zuletzt etwas geändert hat. */
  private rulesPages: Page[] | null = null;
  private rulesChangedAt = 0;
  private rulesTimer = 0;
  private autoTimer = 0;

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
    this.watchPages();
    if (this.loaded) this.connect();
    else void this.load();
  }

  /** Verbindung beenden (Kampagne geschlossen). Angaben bleiben gespeichert; Änderungen bleiben im Ausgang. */
  stop(): void {
    this.running = false;
    this.unsubscribe?.();
    this.unsubscribe = null;
    window.clearTimeout(this.captureTimer);
    window.clearTimeout(this.mirrorTimer);
    window.clearTimeout(this.rulesTimer);
    window.clearTimeout(this.autoTimer);
    // Was der Spielleiter gerade noch an einer Figur geändert hat, kommt jetzt in den Ausgang (geht beim nächsten Öffnen hinaus).
    try {
      this.captureLocal();
    } catch {
      // Die Kampagne schließt schon; der Wert steht auf der Seite.
    }
    this.close();
  }

  private async load(): Promise<void> {
    try {
      const config = revivePlayerLink(readJson(await this.ws.store.loadSetting(SETTING)));
      const shownFor = reviveShownFor(readJson(await this.ws.store.loadSetting(SHOWN_SETTING)));
      const keys = stringMap(readJson(await this.ws.store.loadSetting(KEYS_SETTING)));
      const images = stringMap(readJson(await this.ws.store.loadSetting(IMAGES_SETTING)));
      const savedRules = reviveSavedRules(readJson(await this.ws.store.loadSetting(RULES_SETTING)));
      const rulesAuto = readJson(await this.ws.store.loadSetting(RULES_AUTO_SETTING)) === true;
      this.loaded = true;
      this.set({ keys, images, savedRules, rulesAuto });
      if (config) {
        this.set({ config, shownFor });
        this.connect();
        this.scheduleRulesCheck();
      }
    } catch {
      // Ohne lesbare Angaben bleibt die Verbindung einfach aus.
      this.loaded = true;
    }
  }

  private async saveConfig(config: PlayerLinkConfig | null): Promise<void> {
    await this.ws.store.saveSetting(SETTING, JSON.stringify(config));
  }

  private async saveKeys(keys: Record<string, string>): Promise<void> {
    this.set({ keys });
    await this.ws.store.saveSetting(KEYS_SETTING, JSON.stringify(keys));
  }

  private async saveShownFor(shownFor: ShownFor | null): Promise<void> {
    this.set({ shownFor });
    try {
      await this.ws.store.saveSetting(SHOWN_SETTING, JSON.stringify(shownFor));
    } catch {
      // Nur Bequemlichkeit (Gold am Knopf nach einem Neustart).
    }
  }

  // ---------------------------------------------------------------- Tisch anlegen, löschen

  /** Alten Tisch beim Dienst löschen: 'ok' (weg), 'kept' (nicht erreichbar) oder 'blocked' (Figuren noch nicht gesichert). */
  private async dissolve(cfg: PlayerLinkConfig): Promise<'ok' | 'kept' | 'blocked'> {
    for (let tries = 0; tries < 3; tries++) {
      try {
        const res = await fetch(`${cfg.url}/api/t/${cfg.table}/aufloesen`, { method: 'POST', headers: { Authorization: `Bearer ${cfg.key}` } });
        if (res.ok || res.status === 404) return 'ok';
        if (res.status !== 409) return 'kept';
      } catch {
        return 'kept';
      }
      // Der Dienst hat die Bestätigung noch nicht – noch einmal melden und kurz warten.
      this.reportStored(true);
      await sleep(800);
    }
    return 'blocked';
  }

  /**
   * Alle Figuren abholen und in der Kampagne speichern, bevor ein Tisch gelöscht wird. true = alles gesichert (oder
   * der Dienst kennt den Tisch ohnehin nicht mehr); false = nicht gelungen (offline, zu langsam).
   */
  private async secureChars(timeoutMs = 20_000): Promise<boolean> {
    const status = (): LinkStatus => this.state.status;
    if (status() === 'refused') return true;
    if (status() !== 'online') this.reconnect();
    const until = Date.now() + timeoutMs;
    let asked = false;
    while (Date.now() < until) {
      if (status() === 'refused') return true;
      if (status() === 'online' && this.hello && this.inbox.length === 0 && !this.draining) {
        this.captureLocal();
        this.reportStored(false);
        // Bilder der Figuren gehören dazu: fehlt eines in der Kampagne, wird es (wieder) geholt.
        const images = this.retryImages();
        const secured = unsecuredChars(this.serverRevs, this.ws.all()).length === 0 && this.groupSecured();
        // Fehlt etwas (etwa weil eine Seite endgültig gelöscht wurde), einmal ausdrücklich danach fragen.
        if (!secured && !asked) {
          asked = true;
          this.sendSync();
        }
        if (secured && Object.keys(this.unsentStored).length === 0 && images === 0 && this.fetchingImages.size === 0) {
          this.reportStored(true);
          await sleep(300);
          return true;
        }
      }
      await sleep(250);
    }
    return false;
  }

  /**
   * Neuen Tisch beim Dienst anlegen und sofort verbinden. Ein alter Tisch wird vorher aufgelöst – nach dem Sichern.
   * Lässt er sich nicht löschen, bleibt alles beim alten Tisch (Fehler), damit niemand mehr dort schreibt, wo Weltwerk
   * nicht mehr abholt.
   */
  async setUp(rawUrl: string): Promise<void> {
    const url = normalizeServiceUrl(rawUrl);
    if (!url) throw new Error('Das ist keine gültige Adresse. Sie beginnt mit https://');
    const old = this.state.config;
    if (old) await this.secureAndDissolve(old);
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
    const config: PlayerLinkConfig = { url, table: t.table, key: t.key, code: t.code };
    await this.saveConfig(config);
    this.close();
    this.resetSession();
    this.set({ ...EMPTY, config, images: this.state.images });
    await this.saveKeys({});
    await this.saveShownFor(null);
    await this.saveRules(null);
    await this.saveRulesAuto(false);
    this.connect();
  }

  /** Verbindung lösen: erst alle Figuren sichern, dann wird der Tisch beim Dienst gelöscht und Weltwerk vergisst ihn. */
  async forget(): Promise<void> {
    const old = this.state.config;
    if (old) await this.secureAndDissolve(old);
    await this.saveConfig(null);
    this.close();
    this.resetSession();
    this.set({ ...EMPTY, images: this.state.images });
    await this.saveKeys({});
    await this.saveShownFor(null);
    await this.saveRules(null);
    await this.saveRulesAuto(false);
  }

  /** Alles sichern, dann den Tisch löschen – gelingt eins davon nicht, ein Fehler, und Weltwerk bleibt beim Tisch. */
  private async secureAndDissolve(cfg: PlayerLinkConfig): Promise<void> {
    if (!(await this.secureChars())) throw new Error(NOT_SECURED);
    const result = await this.dissolve(cfg);
    if (result === 'blocked') throw new Error(NOT_DISSOLVED);
    if (result === 'kept') throw new Error(`${UNREACHABLE} ${NOT_DISSOLVED}`);
  }

  /** Neuer Einladungscode: der alte Einladungslink gilt nicht mehr. Spieler mit persönlichem Link bleiben dabei. */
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

  // ---------------------------------------------------------------- Spieler verwalten

  /** Persönlicher Link eines Spielers, wenn Weltwerk seinen Schlüssel kennt (sonst erst „Neuer persönlicher Link“). */
  personalLinkOf(player: string): string | null {
    const cfg = this.state.config;
    const key = this.state.keys[player];
    return cfg && key ? personalLink(cfg, player, key) : null;
  }

  /** Neuer persönlicher Link: der alte gilt danach nicht mehr (Geräte mit ihm werden getrennt). Liefert den Link. */
  async newPlayerLink(player: string): Promise<string> {
    const cfg = this.state.config;
    if (!cfg) throw new Error('Noch kein Tisch für Spieler eingerichtet.');
    const res = await this.post('spieler-link', { player });
    const body = (await res.json().catch(() => null)) as NewPlayerKey | null;
    if (!body || body.player !== player || !isToken(body.key, 20, 80)) throw new Error('Der Dienst hat keinen neuen Link geliefert.');
    await this.saveKeys({ ...this.state.keys, [player]: body.key });
    return personalLink(cfg, player, body.key);
  }

  /**
   * Schlüssel aus dem Beitritt übernehmen, die der Dienst nur bis zur Bestätigung bereithält: erst in der Kampagne
   * speichern, dann melden – danach kennt der Dienst wieder nur die Prüfsumme.
   */
  private async takeKeys(accounts: readonly PlayerAccount[]): Promise<void> {
    const fresh = accounts.filter((a): a is PlayerAccount & { key: string } => typeof a.key === 'string' && isToken(a.key, 20, 80));
    if (fresh.length === 0) return;
    const keys = { ...this.state.keys };
    for (const a of fresh) keys[a.id] = a.key;
    try {
      await this.saveKeys(keys);
    } catch {
      // Nicht gespeichert: nicht bestätigen, der Dienst schickt den Schlüssel beim nächsten Mal wieder.
      return;
    }
    this.send({ t: 'stored', revs: {}, keys: fresh.map((a) => a.id) });
  }

  /**
   * Spieler vom Tisch nehmen: erst alle Figuren sichern, dann löscht der Dienst Spieler, Geräte und Figuren – die
   * Seiten bleiben in der Kampagne. Gibt seinen Platz am Tisch frei.
   */
  async removePlayer(player: string): Promise<void> {
    if (!(await this.secureChars())) throw new Error(NOT_SECURED);
    await this.post('spieler-entfernen', { player });
    const { [player]: _gone, ...keys } = this.state.keys;
    await this.saveKeys(keys);
  }

  /** Sperren: der persönliche Link gilt nicht mehr, seine Figuren bleiben. Entsperren geht über „Neuer persönlicher Link“. */
  async blockPlayer(player: string, blocked: boolean): Promise<void> {
    await this.post('spieler-sperren', { player, blocked });
  }

  // ---------------------------------------------------------------- Verbindung

  private resetSession(): void {
    this.hello = false;
    this.charsKnown = false;
    this.serverRevs = {};
    this.inflight.clear();
    this.groupServerRev = null;
    this.groupOnWay = { stamps: {}, at: 0 };
    this.lastFieldSet = null;
    this.unsentStored = {};
    this.goneImages.clear();
    this.needsResync = false;
  }

  private close(): void {
    window.clearTimeout(this.timer);
    window.clearInterval(this.ping);
    this.hello = false;
    const s = this.socket;
    this.socket = null;
    if (s) {
      s.onclose = null;
      s.onmessage = null;
      s.close();
    }
  }

  private send(m: ClientMessage): boolean {
    const s = this.socket;
    if (!s || s.readyState !== WebSocket.OPEN || !this.hello) return false;
    s.send(JSON.stringify(m));
    return true;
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
        // Unbestätigtes nach einer Weile noch einmal senden (der Dienst bestätigt nicht, was er gebremst hat).
        this.flushOutbox();
      }, 15_000);
    };
    s.onmessage = (e) => {
      this.lastPong = Date.now();
      if (typeof e.data !== 'string' || e.data === 'pong') return;
      const m = parseServerMessage(e.data);
      if (!m) return;
      switch (m.t) {
        case 'players':
          this.set({ players: m.players, accounts: (m.accounts ?? []).map(({ key: _key, ...a }) => a) });
          void this.takeKeys(m.accounts ?? []);
          break;
        case 'bye':
          // Der Tisch wurde aufgelöst (etwa von einem zweiten Rechner aus).
          this.close();
          this.set({ status: 'refused' });
          break;
        case 'hello':
          this.set({ shown: m.shown, history: m.history, ...(m.rules !== undefined ? { rules: m.rules } : {}) });
          this.onHello(m.serverTime, m.chars, m.group?.rev);
          this.autoRelease();
          break;
        case 'shown':
          this.set({ shown: m.shown, history: m.history });
          break;
        case 'char':
        case 'ack':
        case 'refused':
        case 'lost':
          if (m.char === GROUP_DOC) {
            if (m.t === 'char' || m.t === 'ack') this.groupServerRev = Math.max(this.groupServerRev ?? 0, m.rev);
          } else if (m.t === 'char' || m.t === 'ack') this.serverRevs[m.char] = Math.max(this.serverRevs[m.char] ?? 0, m.rev);
          this.inbox.push(m);
          void this.drain();
          break;
        case 'fieldSet':
          break;
        case 'rules':
          this.set({ rules: m.rules });
          this.rulesReply?.(m.rules);
          break;
      }
    };
    s.onclose = () => {
      window.clearInterval(this.ping);
      if (this.socket !== s) return;
      this.socket = null;
      this.hello = false;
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

  /** Begrüßung: Uhr stellen, abgleichen, Bogen hochladen, Ausgang senden. Ein alter Dienst kennt keine Figuren. */
  private onHello(serverTime: number | undefined, chars: { id: string; rev: number }[] | undefined, group: number | undefined): void {
    this.hello = true;
    this.groupServerRev = group ?? null;
    this.charsKnown = serverTime !== undefined || chars !== undefined;
    if (!this.charsKnown) return;
    if (serverTime !== undefined) {
      const before = this.clock();
      this.clock = stampClock('sl', serverTime - Date.now());
      this.clock.observe(before);
    }
    this.serverRevs = {};
    for (const c of chars ?? []) this.serverRevs[c.id] = c.rev;
    this.inflight.clear();
    this.groupOnWay = { stamps: {}, at: 0 };
    this.helloGroup();
    this.lastFieldSet = null;
    this.uploadFieldSet();
    this.reportStored(false);
    this.flushOutbox();
    this.retryImages();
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

  // ---------------------------------------------------------------- Zeigen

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

  // ---------------------------------------------------------------- Regelwerk freigeben

  private async saveRules(savedRules: SavedRules | null): Promise<void> {
    this.set({ savedRules });
    await this.ws.store.saveSetting(RULES_SETTING, JSON.stringify(savedRules));
  }

  /** Ein Blob unter regeln/<hash>: fragen, ob er schon da ist (HEAD 200), sonst hochladen. */
  private async putRulesBlob(cfg: PlayerLinkConfig, bytes: Uint8Array<ArrayBuffer>): Promise<{ hash: string; bytes: number }> {
    if (bytes.byteLength > RULES_BLOB_LIMIT) throw new Error('Ein Teil des Regelwerks ist zu groß für den Dienst. Blende große Seiten für Spieler aus und versuche es noch einmal.');
    const hash = await sha256(bytes);
    const at = `${cfg.url}/api/t/${cfg.table}/regeln/${hash}`;
    const auth = { Authorization: `Bearer ${cfg.key}` };
    const head = await call(at, { method: 'HEAD', headers: auth });
    if (head.status !== 200) {
      const put = await call(at, { method: 'PUT', headers: { ...auth, 'Content-Type': RULES_BLOB_TYPE }, body: bytes });
      if (!put.ok) throw new Error(put.status === 404 || put.status === 405 ? 'Der Dienst kennt das Regelwerk noch nicht – er muss erst erneuert werden.' : await failText(put));
    }
    return { hash, bytes: bytes.byteLength };
  }

  /**
   * Regelwerk freigeben: jedes Stück als gzip unter seiner Prüfsumme hochladen (nur, was fehlt), dann das Verzeichnis
   * mit den Prüfsummen, dann dem Dienst die Freigabe melden. Er nimmt sie nur an, wenn alle Teile da sind.
   */
  async releaseRules(build: RulesBuild, attempt = 1): Promise<void> {
    const cfg = this.state.config;
    if (!cfg) throw new Error('Noch kein Tisch für Spieler eingerichtet.');
    if (this.state.releasing) return;
    try {
      const chunks: { hash: string; bytes: number }[] = [];
      for (const [i, chunk] of build.chunks.entries()) {
        this.set({ releasing: `Lade Teil ${i + 1} von ${build.chunks.length + 1} …` });
        chunks.push(await this.putRulesBlob(cfg, await gzip(JSON.stringify(chunk))));
      }
      this.set({ releasing: `Lade Teil ${build.chunks.length + 1} von ${build.chunks.length + 1} …` });
      const at = Date.now();
      const index = await this.putRulesBlob(cfg, await gzip(JSON.stringify({ ...withChunkHashes(build.index, chunks), at })));
      const release = makeRelease(index, chunks, at, build.index.pages.length);
      const reply = this.awaitRulesReply();
      if (!this.send({ t: 'rules', rules: release })) throw new Error('Gerade keine Verbindung zum Dienst – die Teile liegen schon dort. Versuche es gleich noch einmal.');
      const answer = await reply;
      // Der Dienst antwortet mit der gültigen Freigabe; eine andere heißt: abgelehnt (etwa ein Teil inzwischen weg).
      if (answer !== undefined && answer?.index !== release.index) {
        if (attempt < 2) {
          this.set({ releasing: null });
          return await this.releaseRules(build, attempt + 1);
        }
        throw new Error('Der Dienst hat die Freigabe nicht angenommen – ein Teil fehlt dort. Versuche es gleich noch einmal.');
      }
      await this.saveRules({ fingerprint: build.fingerprint, release });
      this.set({ rules: release, rulesProblem: null });
      // Was sich während des Hochladens geändert hat, fällt bei der nächsten Prüfung auf.
      this.scheduleRulesCheck();
    } finally {
      this.set({ releasing: null });
    }
  }

  /** Das Regelwerk der Seiten, wie es jetzt ist, an die Spieler geben (Hinweis im Hauptfenster, selbsttätige Freigabe). */
  async releaseCurrentRules(): Promise<void> {
    if (this.state.releasing) return;
    if (!this.hello) throw new Error('Gerade keine Verbindung zum Dienst. Versuche es gleich noch einmal.');
    const build = this.readRules();
    await this.releaseRules(build);
    this.set({ rulesProblem: null });
  }

  /** Fingerabdruck der Seiten neu lesen und merken. */
  private readRules(): RulesBuild {
    this.rulesPages = rulesPagesOf(this.ws.all());
    const build = buildRulesPackage(this.ws.all(), { now: 0 });
    if (this.state.rulesNow !== build.fingerprint) this.set({ rulesNow: build.fingerprint });
    return build;
  }

  /** Kurz nach der letzten Änderung prüfen, ob die Spieler noch den Stand der Seiten haben. */
  private scheduleRulesCheck(): void {
    window.clearTimeout(this.rulesTimer);
    if (!this.running || !this.state.config || !this.state.savedRules) return;
    this.rulesTimer = window.setTimeout(() => this.checkRules(), RULES_CHECK_MS);
  }

  private checkRules(): void {
    if (!this.running || !this.state.savedRules) return;
    const seen = this.rulesPages;
    if (seen && this.state.rulesNow !== null && samePages(seen, rulesPagesOf(this.ws.all()))) {
      // Nach einem Fehlschlag nicht bei jeder beliebigen Änderung wieder versuchen – erst beim Verbinden oder nach
      // der nächsten Änderung am Regelwerk.
      if (!this.state.rulesProblem) this.autoRelease();
      return;
    }
    const before = this.state.rulesNow;
    this.readRules();
    if (seen && before !== this.state.rulesNow) this.rulesChangedAt = Date.now();
    this.autoRelease();
  }

  private async saveRulesAuto(rulesAuto: boolean): Promise<void> {
    this.set({ rulesAuto, rulesProblem: null });
    await this.ws.store.saveSetting(RULES_AUTO_SETTING, JSON.stringify(rulesAuto));
  }

  /** „Änderungen am Regelwerk von selbst an die Spieler geben“ ein- oder ausschalten. */
  async setRulesAuto(on: boolean): Promise<void> {
    await this.saveRulesAuto(on);
    this.autoRelease();
  }

  /** Ist es eingeschaltet und das Regelwerk geändert: etwa 60 s nach der letzten Änderung hinausgeben. */
  private autoRelease(): void {
    window.clearTimeout(this.autoTimer);
    if (!this.running || !this.hello || this.state.releasing) return;
    const wait = autoReleaseIn(this.state.rulesAuto, rulesStateOf(this.state), this.rulesChangedAt, Date.now());
    if (wait === null) return;
    if (wait > 0) {
      this.autoTimer = window.setTimeout(() => this.autoRelease(), wait);
      return;
    }
    // Scheitert es, sagt es der Hinweis im Hauptfenster (mit Knopf); beim nächsten Verbinden geht es von selbst weiter.
    this.releaseCurrentRules().catch((e: unknown) => this.set({ rulesProblem: e instanceof Error ? e.message : String(e) }));
  }

  private rulesReply: ((rules: RulesRelease | null) => void) | null = null;

  /** Auf die Antwort des Dienstes zur Freigabe warten (höchstens 8 s; undefined = keine Antwort gekommen). */
  private awaitRulesReply(): Promise<RulesRelease | null | undefined> {
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        this.rulesReply = null;
        resolve(undefined);
      }, 8000);
      this.rulesReply = (rules) => {
        window.clearTimeout(timer);
        this.rulesReply = null;
        resolve(rules);
      };
    });
  }

  /** Freigabe zurückziehen: die Spieler-App bekommt kein Regelwerk mehr (was sie schon hat, behält sie offline). */
  async withdrawRules(): Promise<void> {
    if (!this.send({ t: 'rules', rules: null })) throw new Error('Gerade keine Verbindung zum Dienst. Versuche es gleich noch einmal.');
    await this.saveRules(null);
    this.set({ rules: null });
  }

  // ---------------------------------------------------------------- Figuren: Seiten beobachten

  /** Änderungen an Figuren-Seiten erkennen (Werte-Block, Titel) – gebündelt kurz nach der letzten Änderung. */
  private watchPages(): void {
    this.unsubscribe?.();
    for (const { page } of charPages(this.ws.all())) {
      this.snaps.set(page.id, page);
      // Eine Änderung nach dem Ansehen gewinnt immer: die Uhr steht nach dem spätesten gesehenen Stempel.
      for (const entry of Object.values(ownCharBlock(page)?.char.e ?? {})) this.clock.observe(entry.s);
    }
    for (const entry of Object.values(ownGroupBlock(this.ws.get(GROUP_PAGE_ID))?.group.e ?? {})) this.clock.observe(entry.s);
    this.groupSeen = ownGroupBlock(this.ws.get(GROUP_PAGE_ID)) ?? null;
    this.unsubscribe = this.ws.subscribe(() => {
      this.scheduleRulesCheck();
      window.clearTimeout(this.captureTimer);
      this.captureTimer = window.setTimeout(() => {
        this.captureLocal();
        this.keepGroup();
        this.refreshMirrors();
        this.uploadFieldSet();
      }, 700);
    });
    // Beim Öffnen: Werte-Blöcke gebauter Figuren nach dem aktuellen Regelwerk spiegeln.
    this.refreshMirrors();
  }

  /** Werte aus dem Charakterbau (nach dem Regelwerk der eigenen Seiten) für den Werte-Block einer gebauten Figur. */
  private derive: DeriveValues = (e, fields) => characterDerived(campaignRulesOf(this.ws), fields, e)?.values ?? null;

  private releasedCheck: { lookup: RulesLookup; fingerprint: string; same: boolean } | null = null;

  /**
   * Die Ableitung, wie die Spieler-App sie hat: nur, wenn das Regelwerk der Seiten genau das freigegebene ist (sonst
   * null). Damit vergleicht pageChangeEntries einen Wert des Spielleiters – ist das Regelwerk seit der Freigabe
   * geändert oder gar nicht freigegeben, geht jeder seiner Werte als eigener Wert hinaus (Entscheidung 2), statt still
   * wegzufallen, weil er zufällig der neuen, noch nicht freigegebenen Regel gleicht. Geprüft wird neu nur, wenn sich
   * eine Regelseite geändert hat.
   */
  private deriveAsReleased: DeriveValues = (e, fields) => {
    const saved = this.state.savedRules;
    if (!saved || this.state.rules === null) return null;
    const lookup = campaignRulesOf(this.ws);
    const c = this.releasedCheck;
    if (!c || c.lookup !== lookup || c.fingerprint !== saved.fingerprint) {
      this.releasedCheck = { lookup, fingerprint: saved.fingerprint, same: buildRulesPackage(this.ws.all(), { now: 0 }).fingerprint === saved.fingerprint };
    }
    return this.releasedCheck?.same ? this.derive(e, fields) : null;
  };

  /**
   * Werte-Blöcke gebauter Figuren nachziehen, wenn sich das Regelwerk geändert hat (eine Klasse bekommt einen anderen
   * Trefferwürfel …). Nur der Spiegel – Einträge entstehen dabei keine, und die Seite gilt danach als gesehen.
   */
  private refreshMirrors(): void {
    window.clearTimeout(this.mirrorTimer);
    if (!this.running) return;
    // Tippt er gerade (auch im Regelwerk), kommt der Spiegel kurz danach – nie mitten in ein Feld hinein.
    if (typingNow()) {
      this.mirrorTimer = window.setTimeout(() => this.refreshMirrors(), 1500);
      return;
    }
    const sets = fieldSetsOf(this.ws);
    for (const { page } of charPages(this.ws.all())) {
      if (!ownCharBlock(page) || this.snaps.get(page.id) !== page) continue;
      const next = refreshDerivedStats(page, sets, this.derive);
      if (next) this.writeCharPage(page, next);
    }
  }

  /**
   * Was der Spielleiter an Figuren-Seiten geändert hat (seit dem letzten gesehenen Stand), als Einträge in den
   * Ausgang. `only`: nur diese Seite (vor dem Anwenden von Eingehendem).
   */
  private captureLocal(only?: string): void {
    const pages = only ? [this.ws.get(only)].filter((p): p is Page => p !== undefined) : this.ws.all();
    let any = false;
    for (const page of pages) {
      if (!ownCharBlock(page)) continue;
      const snap = this.snaps.get(page.id);
      if (snap === page) continue;
      if (!snap) {
        this.snaps.set(page.id, page);
        continue;
      }
      const entries = pageChangeEntries(snap, page, fieldSetsOf(this.ws), this.clock(), this.deriveAsReleased);
      if (Object.keys(entries).length === 0) {
        this.snaps.set(page.id, page);
        continue;
      }
      const r = commitLocalEntries(page, entries, fieldSetsOf(this.ws), this.derive);
      if (r.ok) {
        this.writeCharPage(page, r.page);
        any = true;
      } else this.snaps.set(page.id, page);
    }
    if (any) this.flushOutbox();
  }

  /**
   * Die neue Fassung einer Figuren-Seite (oder der Seite der Gruppe) schreiben: Blöcke im offenen Editor an Ort und Stelle (Schreibmarke bleibt),
   * sonst die ganze Seite. Danach ist sie der gesehene Stand.
   */
  private writeCharPage(before: Page, after: Page): void {
    const id = after.id;
    const ids = (isGroupPageId(id) ? [GROUP_BLOCK_ID] : [statsBlockId(id), ownCharBlock(after)?.id]).filter((x): x is string => typeof x === 'string');
    let whole = false;
    for (const bid of ids) {
      const a = inlineBlock(before, bid);
      const b = inlineBlock(after, bid);
      // Unverändertes nicht neu schreiben (Eingabefelder im Block behalten ihren Stand).
      if (!b || a === b || (a && JSON.stringify(a) === JSON.stringify(b))) continue;
      // Nicht in „Rückgängig“ des Editors: ein Strg+Z des Spielleiters darf Werte der Figur nie zurücksetzen.
      if (!a || !writeInlineBlock(this.ws, id, bid, b, { history: false })) whole = true;
    }
    if (whole) {
      flushEditors();
      this.ws.update(id, () => after, { immediate: true });
      reloadEditors(id, { history: false });
    } else {
      const rest = { title: after.title, blocks: after.blocks };
      const cur = this.ws.get(id);
      if (cur && (cur.title !== rest.title || cur.blocks !== rest.blocks)) this.ws.update(id, (p) => ({ ...p, ...rest }), { immediate: true });
    }
    flushEditors();
    const now = this.ws.get(id);
    if (now) this.snaps.set(id, now);
    if (isGroupPageId(id)) this.groupSeen = ownGroupBlock(now) ?? this.groupSeen;
  }

  // ---------------------------------------------------------------- Figuren: Eingehendes

  /** Warteschlange abarbeiten: anwenden, speichern, erst dann dem Dienst „gespeichert“ melden. */
  private async drain(): Promise<void> {
    if (this.draining || this.inbox.length === 0) return;
    if (typingNow()) {
      this.waitForBlur();
      return;
    }
    this.draining = true;
    try {
      while (this.inbox.length) {
        const m = this.inbox.shift();
        if (!m) break;
        const stored = this.applyIncoming(m);
        if (stored) this.unsentStored[stored.char] = Math.max(this.unsentStored[stored.char] ?? 0, stored.rev);
      }
      flushEditors();
      await this.ws.flush();
      this.reportStored(false);
      if (this.ws.saveState === 'error') window.setTimeout(() => this.reportStored(false), 5000);
      // Kam eine Figur nur zum Teil an (ihr Baustein fehlte), jetzt den ganzen Stand holen.
      if (this.needsResync) {
        this.needsResync = false;
        this.sendSync();
      }
      this.retryImages();
    } finally {
      this.draining = false;
      if (this.inbox.length) void this.drain();
    }
  }

  /** Sobald der Spielleiter das Feld verlässt, geht es weiter (und sicherheitshalber alle paar Sekunden ein Blick). */
  private waitForBlur(): void {
    if (this.waitingForBlur) return;
    this.waitingForBlur = true;
    const go = () => {
      document.removeEventListener('focusout', onOut, true);
      window.clearTimeout(t);
      this.waitingForBlur = false;
      void this.drain();
    };
    const onOut = () => window.setTimeout(go, 50);
    document.addEventListener('focusout', onOut, true);
    const t = window.setTimeout(go, 3000);
  }

  /** „Gespeichert“ an den Dienst – nur, was wirklich in der Kampagnendatei steht. `all`: alle bekannten Stände. */
  private reportStored(all: boolean): void {
    if (!this.charsKnown || this.ws.saveState === 'error' || this.ws.hasUnsaved()) {
      if (this.ws.hasUnsaved() && this.ws.saveState !== 'error') void this.ws.flush().then(() => this.ws.hasUnsaved() || this.reportStored(all));
      return;
    }
    const revs: Record<string, number> = all ? {} : { ...this.unsentStored };
    if (all) {
      const known = knownRevs(this.ws.all());
      for (const id of Object.keys(this.serverRevs)) if (known[id] !== undefined) revs[id] = known[id];
      if (this.groupServerRev !== null && this.groupRev() >= 0) revs[GROUP_DOC] = this.groupRev();
    }
    if (Object.keys(revs).length === 0) return;
    if (this.send({ t: 'stored', revs })) {
      for (const [id, rev] of Object.entries(revs)) if ((this.unsentStored[id] ?? -1) <= rev) delete this.unsentStored[id];
    }
  }

  /** Eine Nachricht auf die Seite der Figur anwenden. Liefert den gespeicherten Stand (für „gespeichert“). */
  private applyIncoming(m: Incoming): { char: string; rev: number } | null {
    if (m.char === GROUP_DOC) return this.applyGroupMessage(m);
    const pageId = charPageId(m.char);
    flushEditors();
    // Was der Spielleiter gerade an dieser Seite geändert hat, kommt zuerst in den Ausgang.
    this.captureLocal(pageId);
    const cur = this.ws.get(pageId);
    if (m.t === 'char') return this.applyChar(m, cur);
    if (!cur) return null;
    if (m.t === 'lost') {
      const next = withLost(cur, m.lost);
      if (next !== cur) this.writeCharPage(cur, next);
      return null;
    }
    if (m.t === 'ack') {
      this.inflight.delete(m.char);
      const next = ackOutbox(cur, m);
      if (next !== cur) this.writeCharPage(cur, next);
      const rev = ownCharBlock(this.ws.get(pageId) ?? next)?.char.rev;
      // Was seit dem Senden dazukam, geht gleich hinterher.
      this.flushOutbox();
      return rev === undefined ? null : { char: m.char, rev };
    }
    this.inflight.delete(m.char);
    const next = dropFromOutbox(cur, m.paths);
    if (next !== cur) this.writeCharPage(cur, next);
    this.set({ problem: REFUSED_TEXT[m.reason] });
    return null;
  }

  // ---------------------------------------------------------------- Gruppe

  private groupPage(): Page | undefined {
    return this.ws.get(GROUP_PAGE_ID);
  }

  /** Holte „Rückgängig“ im Editor einen alten Stand der Gruppe zurück, gleich wieder den neuesten einsetzen. */
  private keepGroup(): void {
    flushEditors();
    const page = this.groupPage();
    if (!page || !this.groupSeen) return;
    const next = keepGroupNewest(page, this.groupSeen);
    if (next === page) return;
    this.writeCharPage(page, next);
    this.flushOutbox();
  }

  /**
   * Die Seite der Gruppe bereitlegen (aus „Spieler am Tisch“), auch bevor ein Spieler etwas hineingelegt hat. Liegt sie im
   * Papierkorb, kommt sie zurück. Liefert ihre Kennung; null = kein Tisch.
   */
  openGroup = (): string | null => {
    const table = this.state.config?.table;
    if (!table) return null;
    const cur = this.groupPage();
    if (!cur) this.ws.put([newGroupPage({ table, order: nextRootOrder(this.ws.all()), now: Date.now() })], { immediate: true });
    else if (cur.deletedAt !== null) this.ws.put(restore(this.ws.all(), cur.id, Date.now()), { immediate: true });
    const page = this.groupPage();
    if (page && !ownGroupBlock(page)) {
      flushEditors();
      this.writeCharPage(page, withGroupBlock(page, table, this.groupSeen));
    }
    if (page) this.groupSeen = ownGroupBlock(this.groupPage()) ?? this.groupSeen;
    // Hat der Tisch schon etwas (die Seite war gelöscht), kommt der ganze Stand.
    if (this.groupServerRev !== null && !this.groupSecured()) this.sendSync();
    return GROUP_PAGE_ID;
  };

  clearGroupJoined = (): void => this.set({ groupJoined: null });

  /** Stand der Gruppe in der Kampagne, wie er an diesem Tisch gilt (−1 = keiner). */
  private groupRev(): number {
    return groupRevAt(this.groupPage(), this.state.config?.table ?? '');
  }

  private groupSecured(): boolean {
    return !this.groupServerRev || this.groupRev() >= this.groupServerRev;
  }

  /** Abgleich anstoßen: was die Kampagne kennt. Nach der Gruppe fragt nur, wer einen Dienst hat, der sie kennt. */
  private sendSync(): void {
    this.send({ t: 'sync', known: knownRevs(this.ws.all()), ...(this.groupServerRev !== null ? { group: Math.max(0, this.groupRev()) } : {}) });
  }

  /** Begrüßung: Fehlt dem Tisch etwas von der Gruppe (neuer Tisch, geleert), geht der ganze Stand in den Ausgang. */
  private helloGroup(): void {
    const table = this.state.config?.table;
    if (this.groupServerRev !== null && table) {
      flushEditors();
      const page = this.groupPage();
      const next = groupHello(page, table, this.groupServerRev);
      if (page && next && next !== page) this.writeCharPage(page, next);
    }
    this.sendSync();
  }

  /** Eine Nachricht über die Gruppe auf ihre Seite anwenden; die Seite entsteht mit den ersten Einträgen. */
  private applyGroupMessage(m: Incoming): { char: string; rev: number } | null {
    const table = this.state.config?.table;
    if (!table) return null;
    flushEditors();
    let cur = this.groupPage();
    if (m.t === 'char') {
      for (const entry of Object.values(m.e)) this.clock.observe(entry.s);
      if (!cur) {
        cur = newGroupPage({ table, order: nextRootOrder(this.ws.all()), now: Date.now() });
        this.ws.put([cur], { immediate: true });
      }
      const joins = groupTextJoins(cur, m);
      const r = applyGroup(withGroupBlock(cur, table, this.groupSeen), m, table);
      if (r.needsFull) this.needsResync = true;
      const [joined] = Object.keys(joins);
      const next = joined === undefined ? r.page : commitGroup(r.page, stampChanges(joins, this.clock()));
      if (next !== cur) this.writeCharPage(cur, next);
      if (joined !== undefined) this.set({ groupJoined: joined });
      this.flushOutbox();
      const rev = this.groupRev();
      return rev < 0 ? null : { char: GROUP_DOC, rev };
    }
    if (!cur) return null;
    let next = cur;
    if (m.t === 'lost') next = groupLost(cur, m.lost);
    else if (m.t === 'ack') next = ackGroup(cur, m.acked);
    else {
      next = refuseGroup(cur, m.paths);
      this.set({ problem: 'Eine Änderung an der Gruppe war zu groß für den Dienst; sie steht nur in Weltwerk.' });
    }
    if (next !== cur) this.writeCharPage(cur, next);
    return null;
  }

  /** Ausgang der Gruppe senden – nur, was nicht schon unterwegs ist. */
  private flushGroup(): void {
    if (this.groupServerRev === null) return;
    if (Date.now() - this.groupOnWay.at >= INFLIGHT_MS) this.groupOnWay = { stamps: {}, at: 0 };
    for (const push of groupPushes(this.groupPage(), this.groupOnWay.stamps)) {
      if (!this.send(push)) return;
      this.groupOnWay = { stamps: { ...this.groupOnWay.stamps, ...stampsOf(push.e) }, at: Date.now() };
    }
  }

  /**
   * Eine Änderung des Spielleiters an der Gruppe: auf dem neuesten Stand gerechnet, gestempelt, auf der Seite gespeichert
   * und gesendet, sobald der Dienst da ist.
   */
  editGroup = (make: (group: CharEntries) => CharChanges): void => {
    flushEditors();
    const cur = this.groupPage();
    const block = ownGroupBlock(cur);
    if (!cur || !block) return;
    const changes = make(block.group.e);
    if (Object.keys(changes).length === 0) return;
    this.writeCharPage(cur, commitGroup(cur, stampChanges(changes, this.clock())));
    this.flushOutbox();
  };

  private applyChar(m: CharMessage, cur: Page | undefined): { char: string; rev: number } | null {
    for (const entry of Object.values(m.e)) this.clock.observe(entry.s);
    const sets = fieldSetsOf(this.ws);
    const name = ownerName(this.state.accounts, m.owner);
    if (!cur) {
      const all = this.ws.all();
      const { page, created } = ensureCharPage(all, {
        doc: { id: m.char, owner: m.owner, rev: m.rev, e: m.e },
        ownerName: name,
        sets,
        order: nextRootOrder(all),
        now: Date.now(),
        full: m.full,
      });
      if (created) {
        this.ws.put([page], { immediate: true });
        this.snaps.set(page.id, page);
        // Nur ein Teil kam an (die Seite fehlte): Stand 0, gleich alles holen.
        if (!m.full) this.needsResync = true;
        const img = ownCharBlock(page)?.char.e['img']?.v;
        if (typeof img === 'string' && img !== '') void this.fetchImage(page.id, img);
      }
      const rev = ownCharBlock(page)?.char.rev;
      return rev === undefined ? null : { char: m.char, rev };
    }
    const r = applyCharToPage(cur, { e: m.e, rev: m.rev, owner: m.owner, full: m.full }, sets, this.derive);
    if (r.needsFull) this.needsResync = true;
    if (!r.ok) {
      this.set({ problem: `Auf der Seite „${cur.title || 'Figur'}“ steht der Baustein der Figur mehrfach – die neuen Werte warten beim Dienst.` });
      return null;
    }
    let page = r.page;
    const block = ownCharBlock(page);
    // Name des Spielers nachtragen, sobald er bekannt ist (nur zum Anzeigen).
    if (block && name && block.owner !== name) page = replaceInlineBlockInPage(page, block.id, { ...block, owner: name }) ?? page;
    this.writeCharPage(cur, page);
    if (r.image !== undefined) void this.fetchImage(cur.id, r.image);
    const rev = ownCharBlock(this.ws.get(cur.id) ?? page)?.char.rev;
    return rev === undefined ? null : { char: m.char, rev };
  }

  /** Das Bild der Figur vom Dienst holen, im Kampagnenordner ablegen und in die Seitenleiste setzen. */
  private async fetchImage(page: string, hash: string | null): Promise<void> {
    if (hash === null) {
      this.ws.update(page, (p) => withCharImage(p, null));
      return;
    }
    const cfg = this.state.config;
    if (!cfg || !isImageHash(hash) || this.fetchingImages.has(hash)) return;
    let file = this.state.images[hash];
    if (!file) {
      this.fetchingImages.add(hash);
      try {
        const res = await fetch(`${cfg.url}/api/t/${cfg.table}/bild/${hash}`, { headers: { Authorization: `Bearer ${cfg.key}` } });
        if (res.status === 404) this.goneImages.add(hash);
        if (!res.ok) return;
        const data = new Uint8Array(await res.arrayBuffer());
        file = await this.ws.store.saveImage(data, 'jpg');
        const images = { ...this.state.images, [hash]: file };
        this.set({ images });
        await this.ws.store.saveSetting(IMAGES_SETTING, JSON.stringify(images));
      } catch {
        // Ohne Bild geht nichts verloren; beim nächsten Abgleich wieder versucht (retryImages).
        return;
      } finally {
        this.fetchingImages.delete(hash);
      }
    }
    const done = file;
    this.ws.update(page, (p) => withCharImage(p, done));
  }

  /** Bilder von Figuren, die noch nicht im Kampagnenordner liegen, (wieder) holen. Liefert, wie viele noch fehlen. */
  private retryImages(): number {
    if (!this.state.config) return 0;
    const missing = missingCharImages(this.ws.all(), this.state.images, this.goneImages);
    for (const { page, hash } of missing) void this.fetchImage(page, hash);
    return missing.length;
  }

  // ---------------------------------------------------------------- Figuren: Ausgehendes

  /** Ausgänge aller Figuren senden (was schon unterwegs ist und sich nicht geändert hat, nicht noch einmal). */
  private flushOutbox(): void {
    if (!this.charsKnown || !this.hello) return;
    this.flushGroup();
    for (const push of pendingPushes(this.ws.all())) {
      const sig = JSON.stringify(push.e);
      const key = `${push.char}:${sig.length}:${Object.keys(push.e).join(',')}`;
      const sent = this.inflight.get(push.char);
      if (sent && sent.key === key && Date.now() - sent.at < INFLIGHT_MS) continue;
      if (this.send(push)) this.inflight.set(push.char, { key, at: Date.now() });
    }
  }

  /** Den Bogen (Feldliste „Spielerfigur“) hochladen, wenn er sich geändert hat. */
  private uploadFieldSet(): void {
    if (!this.charsKnown || !this.hello) return;
    const fieldSet = sheetFieldSet(characterFieldSet(fieldSetsOf(this.ws)));
    const text = JSON.stringify(fieldSet);
    if (text === this.lastFieldSet) return;
    if (jsonBytes(fieldSet) > FIELDSET_LIMIT) {
      this.set({ problem: 'Die Feldliste „Spielerfigur“ ist zu groß für den Dienst; die Spieler sehen den vorigen Bogen.' });
      return;
    }
    if (this.send({ t: 'fieldSet', fieldSet })) this.lastFieldSet = text;
  }

  /** Eine Änderung am Bogen im Baustein der Figur (Weltwerk): stempeln, auf die Seite, in den Ausgang, hinaus. */
  editChar(pageId: string, changes: CharChanges): void {
    if (Object.keys(changes).length === 0) return;
    this.commitEntries(pageId, stampChanges(changes, this.clock()));
  }

  /** Einträge (etwa „zurückholen“ aus dem Verlauf) übernehmen und senden. */
  commitEntries(pageId: string, entries: CharEntries): void {
    flushEditors();
    this.captureLocal(pageId);
    const cur = this.ws.get(pageId);
    if (!cur || !ownCharBlock(cur)) return;
    const r = commitLocalEntries(cur, entries, fieldSetsOf(this.ws), this.derive);
    if (!r.ok) return;
    this.writeCharPage(cur, r.page);
    if (r.image !== undefined) void this.fetchImage(pageId, r.image);
    this.flushOutbox();
  }

  /**
   * Was der Spielleiter gerade an Figuren-Seiten geändert hat, sofort in den Ausgang (vor dem Schließen des Fensters –
   * sonst ginge eine Änderung der letzten 700 ms nie hinaus).
   */
  captureNow(): void {
    if (!this.running) return;
    window.clearTimeout(this.captureTimer);
    try {
      this.captureLocal();
    } catch {
      // Der Wert steht auf der Seite; schlimmstenfalls geht er erst nach der nächsten Änderung hinaus.
    }
  }

  /** Ein neuer Stempel des Spielleiters (für „zurückholen“). */
  stamp(): Stamp {
    return this.clock();
  }

  /** Datei im Kampagnenordner zum Bild einer Figur (Prüfsumme beim Dienst); null = (noch) nicht geholt. */
  imageFile(hash: string): string | null {
    return this.state.images[hash] ?? null;
  }

  /** Steht diese Figur beim Dienst auf einem neueren Stand als in der Kampagne? (für Hinweise) */
  isBehind(charId: string): boolean {
    const page = this.ws.get(charPageId(charId));
    const local = page ? ownCharBlock(page)?.char.rev ?? -1 : -1;
    return (this.serverRevs[charId] ?? -1) > local;
  }

  /** Hinweis zu den Figuren wegklicken. */
  clearProblem(): void {
    this.set({ problem: null });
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

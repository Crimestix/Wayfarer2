/**
 * Sprache zwischen Weltwerk, dem Dienst im Internet und der Spieler-App. Eine Quelle für alle drei: Weltwerk, der
 * Dienst (`dienst/`) und die Spieler-App (`spieler/`) lesen diese Datei.
 *
 * Ein **Tisch** ist die Verbindung einer Kampagne zu ihren Spielern. Der Spielleiter hat den Schlüssel des Tisches,
 * die Spieler den Beitrittscode aus dem Einladungslink. Was gezeigt wird, ist nur Titel und Bild – nie Seitentext,
 * also auch nie ein Geheimnis.
 *
 * Dazu kommen **Spieler** (ab 0.1.18): Wer den Einladungslink öffnet und seinen Namen eingibt, wird ein Spieler mit
 * eigenem Schlüssel (persönlicher Link `/t/<tisch>#p.<spieler>.<schlüssel>`). Spieler führen **Figuren**: flache
 * Einträge mit Stempel (siehe domain/charDoc). Der Dienst verschmilzt sie nur, er versteht sie nicht.
 */
import { isStamp, reviveEntries, reviveLost, type CharEntries, type LostValue, type Stamp } from './charDoc';
import type { RulesRelease } from './rulesPackage';
import type { StatField, StatLayout } from './stats';

export type { RulesRelease };

/**
 * Das gemeinsame Dokument der Gruppe (Inventar, Kasse, Notizen, Quests; siehe domain/group): Kennung und zugleich
 * „Besitzer“. Gebaut wie eine Figur, aber nie eine. Enthält „-“, das in Kennungen des Dienstes nicht vorkommt.
 */
export const GROUP_DOC = 'gruppe-tisch';

/** Was gerade auf den Geräten der Spieler steht. */
export interface ShownItem {
  /** Kennung dieses Zeigens (jedes Zeigen eine neue). */
  id: string;
  title: string;
  /** Prüfsumme des Bildes beim Dienst; null = nur der Titel. */
  image: string | null;
  /** Zeitpunkt (ms). */
  at: number;
}

/** Ein Gerät eines Spielers, wie der Spielleiter es sieht. */
export interface PlayerDevice {
  device: string;
  name: string;
  online: boolean;
  lastSeen: number;
  /** Der Spieler, der mit diesem Gerät angemeldet ist; fehlt bzw. null = nur „Zeigen“ über den Einladungscode. */
  player?: string | null;
}

/** Ein Spieler am Tisch (er selbst sieht nur Kennung und Namen). */
export interface PlayerRef {
  id: string;
  name: string;
}

/** Ein Spieler, wie der Spielleiter ihn unter „Spieler am Tisch“ sieht: mit Geräten und Figuren. */
export interface PlayerAccount {
  id: string;
  name: string;
  createdAt: number;
  /** Zuletzt verbunden (ms); 0 = noch nie. */
  lastSeen: number;
  online: boolean;
  /** Gesperrt: der persönliche Link gilt nicht mehr, die Figuren bleiben. */
  blocked: boolean;
  devices: PlayerDevice[];
  /** Figuren dieses Spielers (Kennung und Name, wie er zuletzt eingetragen war). */
  chars: { id: string; name: string }[];
  /**
   * Persönlicher Schlüssel aus dem Beitritt – nur an den Spielleiter und nur, bis Weltwerk ihn gespeichert hat
   * (`stored` mit `keys`). Danach kennt der Dienst wieder nur die Prüfsumme. So kann Weltwerk den persönlichen Link
   * jederzeit kopieren, ohne den alten zu sperren.
   */
  key?: string;
}

/** Antwort auf „beitreten“: der neue Spieler und sein Schlüssel (nur dieses eine Mal im Klartext). */
export interface JoinReply {
  player: string;
  key: string;
  name: string;
}

/** Antwort auf „Neuer persönlicher Link“ (der alte Schlüssel gilt danach nicht mehr). */
export interface NewPlayerKey {
  player: string;
  key: string;
}

/** Stand einer Figur, wie hello ihn ankündigt: Kennung, Besitzer und Stand beim Dienst. */
export interface CharMeta {
  id: string;
  owner: string;
  rev: number;
}

/**
 * Der Bogen der Spielerfigur: Felder und Anordnung aus der Feldliste „Spielerfigur“ des Spielleiters. Damit baut die
 * Spieler-App den Bogen ohne Regelpaket (rechnet über formulaResults). Der Spielleiter lädt ihn hoch (`fieldSet`),
 * der Dienst schickt ihn bei hello mit.
 */
export interface CharacterFieldSet {
  /** Name der Feldliste („Spielerfigur (5E)“). */
  title: string;
  fields: StatField[];
  layout: StatLayout | null;
}

/** Warum der Dienst einen Teil einer Änderung nicht angenommen hat. */
export type RefusedReason = 'owner' | 'size' | 'limit' | 'missing' | 'level';

/** Antwort beim Anlegen eines Tisches. */
export interface NewTable {
  table: string;
  key: string;
  code: string;
}

export interface HelloMessage {
  t: 'hello';
  name: string;
  shown: ShownItem | null;
  history: ShownItem[];
  /** Dienstzeit (ms) beim Senden – daraus die Abweichung der Geräteuhr für die Stempel. Fehlt bei alten Diensten. */
  serverTime?: number;
  /** Der angemeldete Spieler; null = Spielleiter oder nur über den Einladungscode verbunden. */
  player?: PlayerRef | null;
  /** Figuren, die dieses Gerät sehen darf (Spieler: seine eigenen, Spielleiter: alle). */
  chars?: CharMeta[];
  /** Bogen der Spielerfigur; null = der Spielleiter hat (noch) keinen hochgeladen. */
  fieldSet?: CharacterFieldSet | null;
  /** Freigegebenes Regelwerk (Charakterbau); null = keines. Fehlt bei alten Diensten. */
  rules?: RulesRelease | null;
  /** Stand der Gruppe beim Dienst (0 = noch leer) und wie viele Spieler am Tisch sind (für „Gleich aufteilen“). Fehlt, wenn der Dienst sie nicht kennt (oder für Gäste mit Code). */
  group?: { rev: number; players?: number };
}

/** Einträge einer Figur. `full` = der ganze Stand (auf sync), sonst nur, was gerade gewonnen hat. */
export interface CharMessage {
  t: 'char';
  char: string;
  owner: string;
  rev: number;
  e: CharEntries;
  full: boolean;
}

/** Bestätigung eines push: diese Stempel liegen beim Dienst (Ausgang bis dahin leeren, siehe charDoc.entriesSince). */
export interface AckMessage {
  t: 'ack';
  char: string;
  rev: number;
  acked: Record<string, Stamp>;
}

/** Nicht angenommen: diese Pfade (alle, wenn die ganze Änderung abgelehnt wurde). */
export interface RefusedMessage {
  t: 'refused';
  char: string;
  paths: string[];
  reason: RefusedReason;
}

/**
 * Nur an den Spielleiter: Werte aus dem push eines Spielers, die beim Dienst gegen einen späteren verloren haben. Sonst
 * kennte sie niemand mehr – Weltwerk legt sie in den Verlauf der Figur (mit „zurückholen“).
 */
export interface LostMessage {
  t: 'lost';
  char: string;
  lost: LostValue[];
}

/** Spieler am Tisch für den Spielleiter. `accounts` fehlt bei alten Diensten. */
export interface PlayersMessage {
  t: 'players';
  players: PlayerDevice[];
  accounts?: PlayerAccount[];
}

/** Nachrichten vom Dienst an die Geräte. */
export type ServerMessage =
  | HelloMessage
  | { t: 'shown'; shown: ShownItem | null; history: ShownItem[] }
  | PlayersMessage
  /** Abschied vor dem Trennen (CLOSE_REMOVED, CLOSE_DISSOLVED) – kommt sicher an, auch wenn das Schließen hakt. */
  | { t: 'bye'; code: number }
  | CharMessage
  | AckMessage
  | RefusedMessage
  | LostMessage
  /** Nur an Spieler: Zahl der nicht gesperrten Spieler am Tisch, sobald sie sich ändert (ältere Apps übergehen es). */
  | { t: 'seats'; players: number }
  /** Der Bogen hat sich geändert (der Spielleiter hat die Feldliste neu hochgeladen). */
  | { t: 'fieldSet'; fieldSet: CharacterFieldSet | null }
  /** Das Regelwerk wurde (neu) freigegeben bzw. zurückgezogen (null) – an alle Geräte des Tisches. */
  | { t: 'rules'; rules: RulesRelease | null };

/** Änderung an einer Figur. `create` legt sie an (Spieler: für sich; Spielleiter: für `owner`). */
export interface PushMessage {
  t: 'push';
  char: string;
  e: CharEntries;
  create?: true;
  /** Nur Spielleiter beim Anlegen: für welchen Spieler. */
  owner?: string;
}

/** Nachrichten der Geräte an den Dienst (außer „ping“, das beantwortet Cloudflare selbst). */
export type ClientMessage =
  /**
   * Beim Verbinden: welche Stände dieses Gerät schon hat (Kennung → rev). Der Dienst schickt alles Neuere ganz.
   * `group` = bekannter Stand der Gruppe (0 = nichts): Nur wer das mitschickt, bekommt je etwas über die Gruppe.
   */
  | { t: 'sync'; known: Record<string, number>; group?: number }
  | PushMessage
  /**
   * Nur Spielleiter: diese Stände sind in der Kampagne gespeichert (Voraussetzung zum Auflösen, siehe mayDissolve);
   * `keys`: die persönlichen Schlüssel dieser Spieler sind in der Kampagne gespeichert (der Dienst vergisst sie).
   */
  | { t: 'stored'; revs: Record<string, number>; keys?: string[] }
  /** Nur Spielleiter: Bogen der Spielerfigur hochladen. */
  | { t: 'fieldSet'; fieldSet: CharacterFieldSet | null }
  /** Nur Spielleiter: Regelwerk freigeben (Verzeichnis und Stücke liegen schon unter regeln/<hash>) oder zurückziehen. */
  | { t: 'rules'; rules: RulesRelease | null };

/** Größte Figur beim Dienst (Bytes als JSON). */
export const CHAR_LIMIT = 400_000;
/** Größte Gruppe beim Dienst (Bytes als JSON): mehr als eine Figur, denn jede Buchung einer ganzen Kampagne bleibt stehen. */
export const GROUP_LIMIT = 1_000_000;
/** Größter einzelner push (Bytes als JSON); größere Ausgänge teilt die App auf (siehe splitEntries). */
export const PUSH_LIMIT = 64_000;
/** Größter Bogen (Feldliste mit Anordnung, Bytes als JSON). */
export const FIELDSET_LIMIT = 200_000;
/** Höchstens so viele Spieler je Tisch. */
export const PLAYER_LIMIT = 12;
/** Höchstens so viele Figuren je Spieler. */
export const CHARS_PER_PLAYER = 4;
/** Längster Spielername. */
export const PLAYER_NAME_MAX = 40;

/** Höchstens so viele Einträge merkt sich „Bisher gezeigt“. */
export const HISTORY_LIMIT = 40;

/** Höchstens so viele Geräte kennt ein Tisch; das am längsten nicht gesehene, nicht verbundene macht Platz. */
export const DEVICE_LIMIT = 30;

/** Höchstens so viele Bilder hält ein Tisch (gezeigte und gerade hochgeladene). */
export const IMAGE_COUNT_LIMIT = 60;

/** Schließgründe des Dienstes: Gerät getrennt bzw. neuer Einladungscode (4003), Tisch aufgelöst (4004). */
export const CLOSE_REMOVED = 4003;
export const CLOSE_DISSOLVED = 4004;

/** Antwort auf „Neuer Einladungscode“. */
export interface NewCode {
  code: string;
}

/** Größtes Bild, das der Dienst annimmt (Bytes). Weltwerk verkleinert vorher. */
export const IMAGE_LIMIT = 1_800_000;

// ---------------------------------------------------------------- Regelwerk (Charakterbau)

/**
 * Grenzen des Dienstes für das Regelwerk. Dieselben Zahlen stehen in rulesPackage.ts (RULES_BLOB_LIMIT,
 * RULES_BLOB_COUNT, RULES_BLOB_TYPE) – hier noch einmal, damit der Dienst rulesPackage nicht mitbauen muss (ein Test
 * hält beide gleich).
 */
export const RULES_BLOB_MAX = 1_000_000;
/** Höchstens so viele Regel-Blobs je Tisch und je Freigabe (Verzeichnis + Stücke). */
export const RULES_BLOBS_MAX = 40;
/** Höchstens so viele gepackte Bytes Regelwerk je Tisch (alte und neue Freigabe zusammen, während des Hochladens). */
export const RULES_TABLE_MAX = 16_000_000;
/** MIME-Art beim Hochladen. */
export const RULES_MIME = 'application/gzip';

/** Prüfsumme eines Regel-Blobs (SHA-256 der gepackten Bytes, hexadezimal, klein). */
export const isRulesHash = (value: string | null | undefined): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

/**
 * Eine Freigabe vom Netz prüfen: Verzeichnis und Blobs als Prüfsummen, Zahlen ab 0. Die Blobs kommen ohne Doppel
 * zurück, das Verzeichnis zuerst (fehlt es in der Liste, wird es vorn ergänzt). Zu viele Blobs oder Kaputtes → null.
 */
export function reviveRulesRelease(raw: unknown): RulesRelease | null {
  if (!isObj(raw) || !isRulesHash(raw['index'] as string | undefined) || !Array.isArray(raw['blobs'])) return null;
  const index = raw['index'] as string;
  const at = raw['at'];
  const pages = raw['pages'];
  const bytes = raw['bytes'];
  if (!isNum(at) || at < 0 || !isNum(pages) || pages < 0 || !isNum(bytes) || bytes < 0) return null;
  if (raw['blobs'].length > RULES_BLOBS_MAX + 1 || !raw['blobs'].every((b) => isRulesHash(b as string | undefined))) return null;
  const blobs = [index, ...(raw['blobs'] as string[]).filter((b) => b !== index)];
  const unique = [...new Set(blobs)];
  if (unique.length > RULES_BLOBS_MAX) return null;
  return { index, at: Math.floor(at), pages: Math.floor(pages), bytes: Math.floor(bytes), blobs: unique };
}

/** Kennungen sind kurz, aus Buchstaben und Ziffern – alles andere wird abgewiesen. */
export function isToken(value: string | null | undefined, min = 6, max = 64): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= max && /^[A-Za-z0-9_-]+$/.test(value);
}

/** Geheimnis eines Beitritts (`versuch`): lang genug, dass es niemand errät – der Dienst leitet den Schlüssel daraus ab. */
export const isJoinAttempt = (value: string | null | undefined): value is string => isToken(value, 32, 64);

/** Prüfsumme eines Bildes (SHA-256, klein geschrieben, hexadezimal). */
export function isImageHash(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

function parseJson(raw: string): Record<string, unknown> | null {
  try {
    const m = JSON.parse(raw) as unknown;
    return isObj(m) ? m : null;
  } catch {
    return null;
  }
}

/** Kennung → Zahl, nur gültige Kennungen und ganze Zahlen ab 0. */
function revMap(raw: unknown): Record<string, number> | null {
  if (!isObj(raw)) return null;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) if (isToken(k) && isNum(v) && v >= 0) out[k] = Math.floor(v);
  return out;
}

function charMetas(raw: unknown): CharMeta[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.flatMap((c): CharMeta[] =>
    isObj(c) && typeof c['id'] === 'string' && typeof c['owner'] === 'string' && isNum(c['rev']) ? [{ id: c['id'], owner: c['owner'], rev: c['rev'] }] : [],
  );
}

/** Ein Bogen vom Netz: Felder mit Kennung, Name und Art; die Anordnung, wenn sie eine ist. Sonst null. */
export function reviveCharacterFieldSet(raw: unknown): CharacterFieldSet | null {
  if (!isObj(raw) || !Array.isArray(raw['fields'])) return null;
  const fields = raw['fields'].filter(
    (f): f is StatField => isObj(f) && typeof f['id'] === 'string' && f['id'] !== '' && typeof f['name'] === 'string' && (f['type'] === 'number' || f['type'] === 'text' || f['type'] === 'pool' || f['type'] === 'formula'),
  );
  const layout = isObj(raw['layout']) && Array.isArray(raw['layout']['parts']) ? (raw['layout'] as unknown as StatLayout) : null;
  return { title: typeof raw['title'] === 'string' ? raw['title'] : '', fields, layout };
}

/**
 * Liest eine Nachricht des Dienstes; Unbekanntes oder Kaputtes ergibt null. Alte Nachrichten (ohne die Angaben für
 * Spieler und Figuren) bleiben gültig; fehlerhafte neue Angaben fallen weg, statt die Nachricht zu verwerfen.
 */
export function parseServerMessage(raw: string): ServerMessage | null {
  const m = parseJson(raw);
  if (!m) return null;
  switch (m['t']) {
    case 'shown':
    case 'bye':
      return m as unknown as ServerMessage;
    case 'hello': {
      const h = { ...m } as unknown as HelloMessage;
      if ('serverTime' in m && !isNum(m['serverTime'])) delete h.serverTime;
      if ('player' in m) {
        const p = m['player'];
        h.player = isObj(p) && typeof p['id'] === 'string' && typeof p['name'] === 'string' ? { id: p['id'], name: p['name'] } : null;
      }
      if ('chars' in m) {
        const c = charMetas(m['chars']);
        if (c) h.chars = c;
        else delete h.chars;
      }
      if ('fieldSet' in m) h.fieldSet = m['fieldSet'] === null ? null : reviveCharacterFieldSet(m['fieldSet']);
      // Kaputte Freigabe = keine Angabe (dann gilt das Gemerkte), nicht „zurückgezogen“ – wie bei der Nachricht 'rules'.
      if ('rules' in m) {
        const r = m['rules'] === null ? null : reviveRulesRelease(m['rules']);
        if (r === null && m['rules'] !== null) delete h.rules;
        else h.rules = r;
      }
      if ('group' in m) {
        const g = m['group'];
        if (isObj(g) && isNum(g['rev']) && g['rev'] >= 0) h.group = { rev: Math.floor(g['rev']), ...(isNum(g['players']) && g['players'] >= 1 ? { players: Math.floor(g['players']) } : {}) };
        else delete h.group;
      }
      return h;
    }
    case 'players': {
      if (!Array.isArray(m['players'])) return null;
      const out = { ...m } as unknown as PlayersMessage;
      if ('accounts' in m && !Array.isArray(m['accounts'])) delete out.accounts;
      return out;
    }
    case 'char': {
      const e = reviveEntries(m['e']);
      if (typeof m['char'] !== 'string' || typeof m['owner'] !== 'string' || !isNum(m['rev']) || !e) return null;
      return { t: 'char', char: m['char'], owner: m['owner'], rev: m['rev'], e, full: m['full'] === true };
    }
    case 'ack': {
      if (typeof m['char'] !== 'string' || !isNum(m['rev']) || !isObj(m['acked'])) return null;
      const acked: Record<string, Stamp> = {};
      for (const [k, v] of Object.entries(m['acked'])) if (isStamp(v)) acked[k] = v;
      return { t: 'ack', char: m['char'], rev: m['rev'], acked };
    }
    case 'refused': {
      const reasons: RefusedReason[] = ['owner', 'size', 'limit', 'missing', 'level'];
      const reason = reasons.find((r) => r === m['reason']);
      if (typeof m['char'] !== 'string' || !reason || !Array.isArray(m['paths'])) return null;
      return { t: 'refused', char: m['char'], paths: m['paths'].filter((p): p is string => typeof p === 'string'), reason };
    }
    case 'seats':
      return isNum(m['players']) && m['players'] >= 1 ? { t: 'seats', players: Math.floor(m['players']) } : null;
    case 'fieldSet':
      return { t: 'fieldSet', fieldSet: m['fieldSet'] === null ? null : reviveCharacterFieldSet(m['fieldSet']) };
    case 'rules': {
      // Kaputte Freigabe: lieber ignorieren als das Regelwerk auf dem Gerät für zurückgezogen halten.
      if (m['rules'] === null) return { t: 'rules', rules: null };
      const rules = reviveRulesRelease(m['rules']);
      return rules ? { t: 'rules', rules } : null;
    }
    case 'lost': {
      if (typeof m['char'] !== 'string' || !Array.isArray(m['lost'])) return null;
      const lost = m['lost'].flatMap((l) => reviveLost(l) ?? []);
      return lost.length ? { t: 'lost', char: m['char'], lost } : null;
    }
    default:
      return null;
  }
}

/**
 * Liest eine Nachricht eines Geräts (im Dienst). Kaputtes ergibt null. Einträge werden geprüft (Pfad, Wert, Stempel);
 * Ungültiges fällt weg. Die Größe prüft erst acceptPush (mit Antwort „refused“).
 */
export function parseClientMessage(raw: string): ClientMessage | null {
  if (raw.length > FIELDSET_LIMIT + 1000) return null;
  const m = parseJson(raw);
  if (!m) return null;
  switch (m['t']) {
    case 'sync': {
      const known = revMap(m['known'] ?? {});
      if (!known) return null;
      const group = m['group'];
      return isNum(group) && group >= 0 ? { t: 'sync', known, group: Math.floor(group) } : { t: 'sync', known };
    }
    case 'push': {
      const e = reviveEntries(m['e']);
      if (!isToken(m['char'] as string | null | undefined) || !e) return null;
      const push: PushMessage = { t: 'push', char: m['char'] as string, e };
      if (m['create'] === true) push.create = true;
      if (isToken(m['owner'] as string | null | undefined)) push.owner = m['owner'] as string;
      return push;
    }
    case 'stored': {
      const revs = revMap(m['revs'] ?? {});
      if (!revs) return null;
      const keys = Array.isArray(m['keys']) ? m['keys'].filter((k): k is string => isToken(k as string | null | undefined)).slice(0, PLAYER_LIMIT * 2) : [];
      return keys.length ? { t: 'stored', revs, keys } : { t: 'stored', revs };
    }
    case 'fieldSet':
      return { t: 'fieldSet', fieldSet: m['fieldSet'] === null ? null : reviveCharacterFieldSet(m['fieldSet']) };
    case 'rules': {
      if (m['rules'] === null) return { t: 'rules', rules: null };
      const rules = reviveRulesRelease(m['rules']);
      return rules ? { t: 'rules', rules } : null;
    }
    default:
      return null;
  }
}

/** Neuer Eintrag in „Bisher gezeigt“: vorn, ohne Doppel desselben Bildes mit demselben Titel, begrenzt. */
export function pushHistory(history: ShownItem[], item: ShownItem): ShownItem[] {
  const rest = history.filter((h) => !(h.title === item.title && h.image === item.image));
  return [item, ...rest].slice(0, HISTORY_LIMIT);
}

/**
 * Sprache zwischen Weltwerk, dem Dienst im Internet und der Spieler-App. Eine Quelle für alle drei: Weltwerk, der
 * Dienst (`dienst/`) und die Spieler-App (`spieler/`) lesen diese Datei.
 *
 * Ein **Tisch** ist die Verbindung einer Kampagne zu ihren Spielern. Der Spielleiter hat den Schlüssel des Tisches,
 * die Spieler den Beitrittscode aus dem Einladungslink. Was gezeigt wird, ist nur Titel und Bild – nie Seitentext,
 * also auch nie ein Geheimnis.
 */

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
}

/** Antwort beim Anlegen eines Tisches. */
export interface NewTable {
  table: string;
  key: string;
  code: string;
}

/** Nachrichten vom Dienst an die Geräte. */
export type ServerMessage =
  | { t: 'hello'; name: string; shown: ShownItem | null; history: ShownItem[] }
  | { t: 'shown'; shown: ShownItem | null; history: ShownItem[] }
  | { t: 'players'; players: PlayerDevice[] }
  /** Abschied vor dem Trennen (CLOSE_REMOVED, CLOSE_DISSOLVED) – kommt sicher an, auch wenn das Schließen hakt. */
  | { t: 'bye'; code: number };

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

/** Kennungen sind kurz, aus Buchstaben und Ziffern – alles andere wird abgewiesen. */
export function isToken(value: string | null | undefined, min = 6, max = 64): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= max && /^[A-Za-z0-9_-]+$/.test(value);
}

/** Prüfsumme eines Bildes (SHA-256, klein geschrieben, hexadezimal). */
export function isImageHash(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

/** Liest eine Nachricht des Dienstes; Unbekanntes oder Kaputtes ergibt null. */
export function parseServerMessage(raw: string): ServerMessage | null {
  try {
    const m = JSON.parse(raw) as unknown;
    if (!m || typeof m !== 'object') return null;
    const t = (m as { t?: unknown }).t;
    if (t === 'hello' || t === 'shown' || t === 'players' || t === 'bye') return m as ServerMessage;
    return null;
  } catch {
    return null;
  }
}

/** Neuer Eintrag in „Bisher gezeigt“: vorn, ohne Doppel desselben Bildes mit demselben Titel, begrenzt. */
export function pushHistory(history: ShownItem[], item: ShownItem): ShownItem[] {
  const rest = history.filter((h) => !(h.title === item.title && h.image === item.image));
  return [item, ...rest].slice(0, HISTORY_LIMIT);
}

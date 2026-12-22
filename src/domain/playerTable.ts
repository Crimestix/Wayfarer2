/**
 * Reine Logik des Tisches beim Dienst (`dienst/src/index.ts`): Figuren annehmen und verteilen, Spieler anlegen,
 * Auflösen nur, wenn Weltwerk alles gesichert hat. Der Dienst hat keine Testumgebung – darum steht hier alles, was er
 * entscheidet, als reine Funktion mit Tests; der Dienst selbst speichert und verschickt nur.
 *
 * Der Dienst versteht Figuren nicht: er verschmilzt Einträge mit `mergeEntries` und zählt `rev` hoch.
 */
import { clampEntries, compareStamp, jsonBytes, mergeEntries, type CharDoc, type CharEntries, type Stamp } from './charDoc';
import {
  CHAR_LIMIT,
  CHARS_PER_PLAYER,
  GROUP_DOC,
  GROUP_LIMIT,
  isToken,
  PLAYER_LIMIT,
  PLAYER_NAME_MAX,
  PUSH_LIMIT,
  type AckMessage,
  type CharacterFieldSet,
  type CharMessage,
  type CharMeta,
  type HelloMessage,
  type LostMessage,
  type PlayerAccount,
  type PlayerDevice,
  type PlayerRef,
  type PushMessage,
  type RefusedMessage,
  type RulesRelease,
  type ShownItem,
  RULES_BLOB_MAX,
  RULES_BLOBS_MAX,
  RULES_MIME,
  RULES_TABLE_MAX,
} from './playerProtocol';

/** Wer schreibt: der Spielleiter oder ein angemeldeter Spieler. */
export type Who = { role: 'sl' } | { role: 'player'; id: string };

export interface PushResult {
  /** Der neue Stand (unverändert, wenn nichts angenommen wurde; null, wenn es die Figur nicht gibt). */
  stored: CharDoc | null;
  /** true = `stored` muss gespeichert werden (rev ist gestiegen). */
  write: boolean;
  /** An das sendende Gerät. */
  ack?: AckMessage;
  /** An den Spielleiter und die Geräte des Besitzers (auch an das sendende – es ignoriert, was es schon hat). */
  broadcast?: CharMessage;
  /** An das sendende Gerät: nichts angenommen – oder (Grund 'level') nur ein Teil, dann zusammen mit dem ack. */
  refused?: RefusedMessage;
  /** Nur an den Spielleiter: Werte eines Spieler-push, die gegen einen späteren verloren haben (für den Verlauf). */
  lost?: LostMessage;
}

const refuse = (stored: CharDoc | null, push: PushMessage, reason: RefusedMessage['reason']): PushResult => ({
  stored,
  write: false,
  refused: { t: 'refused', char: push.char, paths: Object.keys(push.e).sort(), reason },
});

/** Wie build.B.release und build.GM_PREFIX (hier ohne Abhängigkeit, damit der Dienst klein bleibt; ein Test prüft
 * die Gleichheit). */
export const RELEASE_PATH = 'gm/lvl';
export const GM_PATHS = 'gm/';

/**
 * Was ein **Spieler** nicht schreiben darf: `gm/*` (schreibt nur der Spielleiter) fällt aus seinem push heraus und wird
 * mit Grund 'level' gemeldet. Stufen (`lvl/<n>`) stellt der Spieler seit 17. 12. 2026 selbst ein, frei bis 20 wie bei
 * D&D Beyond – sie werden nie mehr wegen der Freigabe abgelehnt (ein gespeichertes `gm/lvl` bleibt, wirkt aber nicht).
 * Ältere Spieler-Apps schicken dieselben Pfade und bleiben so verträglich. Der Spielleiter wird nie gefiltert
 * (acceptPush ruft das nur für Spieler).
 */
export function levelGuard(push: CharEntries): { keep: CharEntries; refused: string[] } {
  const keep: CharEntries = {};
  const refused: string[] = [];
  for (const [path, entry] of Object.entries(push)) {
    if (path.startsWith(GM_PATHS)) refused.push(path);
    else keep[path] = entry;
  }
  return { keep, refused: refused.sort() };
}

/** Der größere von zwei Stempeln. */
const later = (a: Stamp, b: Stamp): Stamp => (compareStamp(a, b) >= 0 ? a : b);

/**
 * Einen push annehmen.
 * - Spieler schreiben nur in eigene Figuren („owner“); anlegen nur bis CHARS_PER_PLAYER (`owned` = wie viele er hat).
 * - Der Spielleiter schreibt in alle; anlegen nur mit `owner`.
 * - Zu groß (push über PUSH_LIMIT, Figur danach über CHAR_LIMIT) → refused 'size', nichts wird angenommen.
 * - Stempel aus der Zukunft werden gekürzt. Ändert der push nichts (doppelt geschickt), bleibt rev gleich und es
 *   kommt nur ein ack.
 * - Das ack bestätigt je Pfad den späteren von gesendetem und gespeichertem Stempel – so leert das Gerät seinen
 *   Ausgang auch dann, wenn sein Stempel gekürzt wurde oder ein anderer gewann.
 * - Die Gruppe (GROUP_DOC) gehört allen: jeder Spieler und der Spielleiter schreiben alles, angelegt wird sie mit dem
 *   ersten Eintrag von selbst. `gm/*` bleibt auch dort dem Spielleiter vorbehalten.
 */
export function acceptPush(stored: CharDoc | null, push: PushMessage, who: Who, now: number, owned = 0): PushResult {
  if (jsonBytes(push.e) > PUSH_LIMIT) return refuse(stored, push, 'size');
  let base: CharDoc;
  const group = isGroup(push.char);
  if (group) base = stored ?? { id: GROUP_DOC, owner: GROUP_DOC, rev: 0, e: {} };
  else if (!stored) {
    if (!push.create) return refuse(null, push, 'missing');
    if (who.role === 'player') {
      if (owned >= CHARS_PER_PLAYER) return refuse(null, push, 'limit');
      base = { id: push.char, owner: who.id, rev: 0, e: {} };
    } else {
      if (!push.owner) return refuse(null, push, 'owner');
      base = { id: push.char, owner: push.owner, rev: 0, e: {} };
    }
  } else {
    if (who.role === 'player' && stored.owner !== who.id) return refuse(stored, push, 'owner');
    base = stored;
  }
  // Felder des Spielleiters (gm/*) schreibt ein Spieler nie: sie fallen heraus und werden gemeldet.
  let refusedLevel: string[] = [];
  if (who.role === 'player') {
    const g = levelGuard(push.e);
    if (g.refused.length) {
      if (Object.keys(g.keep).length === 0) return refuse(stored, push, 'level');
      refusedLevel = g.refused;
      push = { ...push, e: g.keep };
    }
  }
  const incoming = clampEntries(push.e, now);
  const { merged, changed, lost } = mergeEntries(base.e, incoming);
  // Eine leere Gruppe wird nie gespeichert (sie zählte sonst beim Auflösen).
  const created = !stored && !group;
  const grows = changed.length > 0 || created;
  const next: CharDoc = grows ? { ...base, rev: base.rev + 1, e: merged } : base;
  if (grows && jsonBytes(next) > (group ? GROUP_LIMIT : CHAR_LIMIT)) return refuse(stored, push, 'size');
  const acked: Record<string, Stamp> = {};
  for (const [path, entry] of Object.entries(push.e)) {
    const kept = merged[path];
    acked[path] = kept ? later(entry.s, kept.s) : entry.s;
  }
  const result: PushResult = { stored: next, write: grows, ack: { t: 'ack', char: next.id, rev: next.rev, acked } };
  if (refusedLevel.length) result.refused = { t: 'refused', char: push.char, paths: refusedLevel, reason: 'level' };
  if (changed.length > 0 || created) {
    const e: CharEntries = {};
    for (const path of changed) {
      const entry = merged[path];
      if (entry) e[path] = entry;
    }
    result.broadcast = { t: 'char', char: next.id, owner: next.owner, rev: next.rev, e, full: false };
  }
  // Verdrängtes aus dem push selbst kennte sonst niemand (der Spielleiter bekommt nur Gewonnenes). Was der push
  // verdrängt, kommt beim Spielleiter mit `char` an und landet dort ohnehin im Verlauf.
  if (who.role === 'player') {
    const fromPush = lost.filter((l) => {
      const sent = incoming[l.path];
      return sent !== undefined && compareStamp(sent.s, l.s) === 0;
    });
    if (fromPush.length) result.lost = { t: 'lost', char: next.id, lost: fromPush };
  }
  return result;
}

/** Ist das die Gruppe und keine Figur? */
export const isGroup = (id: string): boolean => id === GROUP_DOC;

/** Darf diese Seite die Figur sehen? Spielleiter alle, Spieler nur eigene. Die Gruppe steht nie unter den Figuren. */
export const maySee = (who: Who, doc: Pick<CharDoc, 'owner'>): boolean => doc.owner !== GROUP_DOC && (who.role === 'sl' || doc.owner === who.id);

/**
 * Antwort auf `sync` mit `group`: die Gruppe ganz, wenn das Gerät einen anderen Stand kennt. „Anderen“, nicht „älteren“:
 * Weltwerk kann von einem früheren Tisch einen höheren mitbringen.
 */
export function groupReply(known: number, doc: CharDoc | null): CharMessage | null {
  if (!doc || !isGroup(doc.id) || doc.rev === known) return null;
  return { t: 'char', char: doc.id, owner: doc.owner, rev: doc.rev, e: doc.e, full: true };
}

/**
 * Bekommt diese Verbindung Nachrichten über die Gruppe? Nur Spielleiter und persönliche Spieler, deren `sync` nach ihr
 * fragte – ein altes Weltwerk, eine alte App und Gäste mit dem Code erfahren nie etwas.
 */
export const hearsGroup = (a: { role: 'sl' | 'spieler'; player?: string | null; group?: boolean }): boolean => a.group === true && (a.role === 'sl' || !!a.player);

/** Warum der Tisch (noch) nicht aufgelöst werden darf; `open` = Kennungen, die Weltwerk noch nicht gesichert hat. */
export function dissolveBlock(open: readonly string[]): string {
  return open.length > 0 && open.every(isGroup)
    ? 'Weltwerk hat Inventar, Quests und Notizen der Gruppe noch nicht gesichert. Weltwerk aktualisieren und mit dem Tisch verbinden, dann löschen.'
    : 'Weltwerk hat noch nicht alle Figuren gesichert. Erst abholen, dann löschen.';
}

/** Antwort auf sync: jede sichtbare Figur ganz, deren rev höher ist als bekannt. */
export function syncReply(known: Record<string, number>, docs: readonly CharDoc[], who: Who): CharMessage[] {
  return docs
    .filter((d) => maySee(who, d) && d.rev > (known[d.id] ?? 0))
    .map((d) => ({ t: 'char', char: d.id, owner: d.owner, rev: d.rev, e: d.e, full: true }));
}

/** Stand der sichtbaren Figuren für hello. */
export function charMetas(docs: readonly Pick<CharDoc, 'id' | 'owner' | 'rev'>[], who: Who): CharMeta[] {
  return docs.filter((d) => maySee(who, d)).map((d) => ({ id: d.id, owner: d.owner, rev: d.rev }));
}

export function helloMessage(input: {
  name: string;
  shown: ShownItem | null;
  history: ShownItem[];
  now: number;
  player: PlayerRef | null;
  docs: readonly Pick<CharDoc, 'id' | 'owner' | 'rev'>[];
  who: Who;
  fieldSet: CharacterFieldSet | null;
  /** Freigegebenes Regelwerk; fehlt = keines. */
  rules?: RulesRelease | null;
  /** Stand der Gruppe; fehlt = nicht ankündigen (Gäste). */
  group?: { rev: number; players?: number };
}): HelloMessage {
  return {
    t: 'hello',
    name: input.name,
    shown: input.shown,
    history: input.history,
    serverTime: input.now,
    player: input.player,
    chars: charMetas(input.docs, input.who),
    fieldSet: input.fieldSet,
    rules: input.rules ?? null,
    ...(input.group ? { group: input.group } : {}),
  };
}

// ---------------------------------------------------------------- Auflösen nur nach Sicherung

/** Hat Weltwerk jede Figur in ihrem jetzigen Stand gespeichert („stored“)? Erst dann darf der Tisch weg. */
export function mayDissolve(slAcked: Record<string, number>, chars: readonly { id: string; rev: number }[]): boolean {
  return chars.every((c) => (slAcked[c.id] ?? -1) >= c.rev);
}

/** Bestätigungen des Spielleiters übernehmen: je Figur der höhere Stand, aber nie über dem, was es gibt. */
export function recordStored(slAcked: Record<string, number>, revs: Record<string, number>, chars: readonly { id: string; rev: number }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of chars) {
    const v = Math.min(c.rev, Math.max(slAcked[c.id] ?? -1, revs[c.id] ?? -1));
    if (v >= 0) out[c.id] = v;
  }
  return out;
}

/** Ruhefrist, nach der ein Tisch sich löschen will, und der Aufschub, wenn noch Ungesichertes da ist. */
export const IDLE_MS = 60 * 24 * 60 * 60 * 1000;
export const RETRY_MS = 30 * 24 * 60 * 60 * 1000;
/**
 * So lange wartet ein Tisch mit ungesicherten Figuren höchstens auf Weltwerk, gerechnet ab der letzten Verbindung des
 * Spielleiters. Danach löscht er sich trotzdem – sonst belegte ein Tisch, zu dem nie wieder ein Weltwerk kommt (Kampagne
 * gelöscht, oder absichtlich so angelegt), den Speicher des Dienstes für immer. Die Figur liegt dann noch auf dem
 * Gerät des Spielers.
 */
export const KEEP_UNSECURED_MS = 180 * 24 * 60 * 60 * 1000;

/**
 * Was der 60-Tage-Alarm tut: löschen, wenn alles gesichert ist – sonst 30 Tage später noch einmal fragen, aber nur,
 * solange sich der Spielleiter in den letzten 180 Tagen verbunden hat (`slSeenAt`).
 */
export function alarmDecision(
  slAcked: Record<string, number>,
  chars: readonly { id: string; rev: number }[],
  now: number,
  slSeenAt: number,
): { dissolve: true } | { dissolve: false; retryAt: number } {
  if (mayDissolve(slAcked, chars) || now - slSeenAt >= KEEP_UNSECURED_MS) return { dissolve: true };
  return { dissolve: false, retryAt: Math.min(now + RETRY_MS, slSeenAt + KEEP_UNSECURED_MS) };
}

/** Darf ein Spieler samt Figuren vom Tisch? Nur, wenn Weltwerk jede seiner Figuren gesichert hat (sie bleiben dort). */
export function mayRemovePlayer(slAcked: Record<string, number>, chars: readonly { id: string; rev: number; owner: string }[], player: string): boolean {
  return mayDissolve(
    slAcked,
    chars.filter((c) => c.owner === player),
  );
}

// ---------------------------------------------------------------- Bremsen (kostenlose Stufe)

/** Eimer für eine Bremse: so viele Nachrichten dürfen gerade noch, Stand der Zeit. */
export interface Bucket {
  tokens: number;
  at: number;
}

/** Bremse für push je Verbindung: Spieler bündeln (1,5 s), der Spielleiter schreibt für mehrere Figuren. */
export const PUSH_RATE = { player: { burst: 30, perSecond: 1 }, sl: { burst: 60, perSecond: 2 } } as const;

/**
 * Eine Nachricht aus dem Eimer nehmen (Token-Bucket). `ok: false` = zu schnell; der Dienst nimmt sie dann nicht an
 * (kein ack), das Gerät behält sie im Ausgang und schickt sie später wieder.
 */
export function takeToken(bucket: Bucket | undefined, now: number, rate: { burst: number; perSecond: number }): { ok: boolean; bucket: Bucket } {
  const prev = bucket ?? { tokens: rate.burst, at: now };
  const tokens = Math.min(rate.burst, prev.tokens + (Math.max(0, now - prev.at) / 1000) * rate.perSecond);
  if (tokens < 1) return { ok: false, bucket: { tokens, at: now } };
  return { ok: true, bucket: { tokens: tokens - 1, at: now } };
}

/**
 * Höchstens so viele geschriebene Figuren-Stände je Tisch und Tag (UTC). Ein Abend mit 6 Spielern braucht weit unter
 * 3.000 (dienst/README.md); die Grenze schützt die 100.000 Schreibzeilen des ganzen Kontos vor einer Endlosschleife.
 */
export const DAY_WRITE_LIMIT = 8000;

export interface DayCount {
  day: number;
  n: number;
}

const dayOf = (now: number): number => Math.floor(now / 86_400_000);

/** Einen Schreibvorgang zählen: `ok: false` = für heute ist Schluss (nichts schreiben, kein ack). */
export function countWrite(count: DayCount | null | undefined, now: number, limit = DAY_WRITE_LIMIT): { ok: boolean; count: DayCount } {
  const day = dayOf(now);
  const cur = count && count.day === day ? count : { day, n: 0 };
  if (cur.n >= limit) return { ok: false, count: cur };
  return { ok: true, count: { day, n: cur.n + 1 } };
}

/** Höchstens so viele hochgeladene, noch an keiner Figur hängende Bilder je Spieler (Zeit zwischen Wählen und Anlegen). */
export const PLAYER_LOOSE_IMAGES = 3;

/**
 * Darf ein Bild hinzukommen? Der Spielleiter hat die Grenze IMAGE_COUNT_LIMIT für sich (Bilder der Spieler zählen
 * nicht mit); ein Spieler darf nur wenige lose Bilder haben – Bilder seiner Figuren sind durch die Zahl der Figuren
 * begrenzt.
 */
export function mayStoreImage(who: Who, counts: { slImages: number; playerLoose: number }, imageLimit: number): boolean {
  return who.role === 'sl' ? counts.slImages < imageLimit : counts.playerLoose < PLAYER_LOOSE_IMAGES;
}

/**
 * So lange hält der Dienst den Schlüssel aus dem Beitritt im Klartext bereit, bis Weltwerk ihn abholt. Danach gilt nur
 * noch die Prüfsumme; der Spielleiter erzeugt bei Bedarf „Neuer persönlicher Link“.
 */
export const PENDING_KEY_MS = 14 * 24 * 60 * 60 * 1000;

export const pendingKeyLive = (createdAt: number, now: number): boolean => now - createdAt < PENDING_KEY_MS;

/** Name eines persönlichen Geräts (etwa „iPhone · Startbildschirm“); ohne brauchbare Angabe der Name des Spielers. */
export function personalDeviceName(raw: string | null | undefined, playerName: string): string {
  const t = (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
  return t === '' ? playerName : t;
}

// ---------------------------------------------------------------- Spieler

/** Name eines Spielers: Leerraum zusammengezogen, gekürzt; leer → null. */
export function cleanPlayerName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.replace(/\s+/g, ' ').trim().slice(0, PLAYER_NAME_MAX).trim();
  return t === '' ? null : t;
}

/** Ist noch Platz für einen Spieler? Gesperrte zählen mit (ihre Figuren liegen ja noch da). */
export const mayAddPlayer = (count: number): boolean => count < PLAYER_LIMIT;

/** Darf dieser Spieler noch eine Figur anlegen? */
export const mayCreateChar = (owned: number): boolean => owned < CHARS_PER_PLAYER;

/** Anmeldung eines Spielers aus der Adresse der Live-Verbindung bzw. eines Bildes: `?p=<spieler>&s=<schlüssel>`. */
export function playerCredentials(get: (name: string) => string | null): { player: string; key: string } | null {
  const player = get('p');
  const key = get('s');
  return isToken(player, 6, 40) && isToken(key, 20, 80) ? { player, key } : null;
}

/** Was der Dienst über einen Spieler speichert (ohne den Schlüssel selbst). */
export interface PlayerRow {
  id: string;
  name: string;
  createdAt: number;
  lastSeen: number;
  blocked: boolean;
  /** Schlüssel aus dem Beitritt, solange Weltwerk ihn nicht gespeichert hat (sonst null). */
  pendingKey?: string | null;
}

export interface DeviceRow {
  id: string;
  name: string;
  lastSeen: number;
  player: string | null;
}

/** Geräte für den Spielleiter (wie bisher), verbundene zuerst. */
export function deviceList(devices: readonly DeviceRow[], online: ReadonlySet<string>): PlayerDevice[] {
  return devices
    .map((d) => ({ device: d.id, name: d.name, online: online.has(d.id), lastSeen: d.lastSeen, player: d.player }))
    .sort((a, b) => Number(b.online) - Number(a.online) || b.lastSeen - a.lastSeen);
}

/** „Spieler am Tisch“: jeder Spieler mit seinen Geräten und Figuren; verbundene zuerst, dann nach Namen. */
export function playerAccounts(
  players: readonly PlayerRow[],
  devices: readonly DeviceRow[],
  chars: readonly { id: string; owner: string; name: string }[],
  online: ReadonlySet<string>,
): PlayerAccount[] {
  const list = deviceList(devices, online);
  return players
    .map((p) => {
      const own = list.filter((d) => d.player === p.id);
      const seen = Math.max(p.lastSeen, ...own.map((d) => d.lastSeen));
      return {
        id: p.id,
        name: p.name,
        createdAt: p.createdAt,
        lastSeen: seen,
        online: own.some((d) => d.online),
        blocked: p.blocked,
        devices: own,
        chars: chars.filter((c) => c.owner === p.id).map((c) => ({ id: c.id, name: c.name })),
        ...(p.pendingKey ? { key: p.pendingKey } : {}),
      };
    })
    .sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name, 'de'));
}

/** Name einer Figur aus ihren Einträgen (für „Spieler am Tisch“, ohne den ganzen Bogen zu lesen). */
export function charName(e: CharEntries): string {
  const v = e['name']?.v;
  return typeof v === 'string' ? v : '';
}

// ---------------------------------------------------------------- Regelwerk (Charakterbau)

/**
 * So lange bleibt ein hochgeladener Regel-Blob liegen, auch wenn ihn (noch) keine Freigabe nennt – die Zeit zwischen
 * dem Hochladen der Stücke und der Nachricht `rules`. Danach räumt der Dienst ihn beim nächsten Hochladen bzw.
 * Freigeben weg.
 */
export const RULES_FRESH_MS = 60 * 60 * 1000;

/** Was der Dienst über einen Regel-Blob weiß (ohne die Bytes). */
export interface RulesBlobRow {
  hash: string;
  bytes: number;
  /** Hochgeladen oder zuletzt vom Spielleiter angefragt (ms). */
  at: number;
}

/** Fängt mit den gzip-Zeichen an? (Schützt vor versehentlich ungepacktem JSON.) */
export const isGzip = (data: Uint8Array): boolean => data.length >= 18 && data[0] === 0x1f && data[1] === 0x8b;

/**
 * Welche Blobs wegfallen: nicht in der gültigen Freigabe genannt und älter als RULES_FRESH_MS. `keep` hält weitere
 * fest (z. B. eine Freigabe, die gerade angenommen wird).
 */
export function rulesBlobsToDrop(rows: readonly RulesBlobRow[], release: RulesRelease | null, now: number, keep: readonly string[] = []): string[] {
  const named = new Set([...(release?.blobs ?? []), ...keep]);
  return rows.filter((r) => !named.has(r.hash) && r.at < now - RULES_FRESH_MS).map((r) => r.hash);
}

export type RulesUploadRefusal = 'type' | 'size' | 'gzip' | 'count' | 'total';

/**
 * Darf ein Regel-Blob hinzukommen? `rows` = was nach dem Aufräumen noch liegt. Schon vorhandene Blobs gehen immer
 * (nur `at` wird erneuert). Die Prüfsumme prüft der Dienst selbst (braucht crypto).
 */
export function mayStoreRulesBlob(
  rows: readonly RulesBlobRow[],
  upload: { hash: string; type: string; data: Uint8Array },
): { ok: true; exists: boolean } | { ok: false; reason: RulesUploadRefusal } {
  if (upload.type.split(';')[0]?.trim().toLowerCase() !== RULES_MIME) return { ok: false, reason: 'type' };
  if (upload.data.length === 0 || upload.data.length > RULES_BLOB_MAX) return { ok: false, reason: 'size' };
  if (!isGzip(upload.data)) return { ok: false, reason: 'gzip' };
  if (rows.some((r) => r.hash === upload.hash)) return { ok: true, exists: true };
  if (rows.length >= RULES_BLOBS_MAX * 2) return { ok: false, reason: 'count' };
  const total = rows.reduce((n, r) => n + r.bytes, 0);
  if (total + upload.data.length > RULES_TABLE_MAX) return { ok: false, reason: 'total' };
  return { ok: true, exists: false };
}

/** Deutsche Antwort und Status für eine Ablehnung beim Hochladen. */
export function rulesUploadError(reason: RulesUploadRefusal): { status: number; text: string } {
  switch (reason) {
    case 'type':
      return { status: 415, text: 'Nur gepacktes Regelwerk (application/gzip).' };
    case 'size':
      return { status: 413, text: 'Dieses Stück des Regelwerks ist zu groß.' };
    case 'gzip':
      return { status: 400, text: 'Das Stück ist nicht gepackt.' };
    case 'count':
      return { status: 507, text: 'Der Tisch hat gerade zu viele Stücke des Regelwerks. In einer Stunde noch einmal freigeben.' };
    case 'total':
      return { status: 507, text: 'Das Regelwerk ist für den Tisch zu groß.' };
  }
}

/**
 * Eine Freigabe annehmen? Nur, wenn jeder genannte Blob beim Dienst liegt. Zurückziehen (null) geht immer.
 * `drop` = was danach wegfällt: alles, was die neue Freigabe nicht nennt und nicht frisch ist.
 */
export function acceptRelease(
  release: RulesRelease | null,
  rows: readonly RulesBlobRow[],
  now: number,
): { ok: true; release: RulesRelease | null; drop: string[] } | { ok: false; missing: string[] } {
  if (release) {
    const have = new Set(rows.map((r) => r.hash));
    const missing = release.blobs.filter((b) => !have.has(b));
    if (missing.length || release.blobs.length > RULES_BLOBS_MAX) return { ok: false, missing };
  }
  return { ok: true, release, drop: rulesBlobsToDrop(rows, release, now) };
}

/**
 * Darf `who` diesen Blob holen? Der Spielleiter alles, was liegt; persönliche Spieler nur Blobs der gültigen
 * Freigabe (so sieht kein Spieler ein halb hochgeladenes, noch nicht freigegebenes Regelwerk). Gäste nie.
 */
export function mayReadRulesBlob(who: Who | null, release: RulesRelease | null, hash: string): boolean {
  if (!who) return false;
  if (who.role === 'sl') return true;
  return release?.blobs.includes(hash) ?? false;
}

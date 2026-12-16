/**
 * Figuren auf einem Gerät der Spieler-App: der letzte Stand jeder Figur samt Ausgang (eigene Änderungen, die der Dienst
 * noch nicht bestätigt hat). Rein – Speichern (IndexedDB) und Senden liegen in spieler/.
 *
 * Erst ein ack leert den Ausgang; ein Stand vom Dienst erledigt nur, was dort schon gleich oder später steht.
 */
import { compareStamp, entriesSince, jsonBytes, mergeEntries, sameJson, type CharEntries, type Stamp } from './charDoc';
import { PUSH_LIMIT, type AckMessage, type CharMessage, type PushMessage, type RefusedMessage } from './playerProtocol';

/** Eine Figur, wie das Gerät sie kennt. */
export interface LocalChar {
  id: string;
  /** Kennung des Spielers, dem sie gehört. */
  owner: string;
  /** Stand beim Dienst, den dieses Gerät zuletzt ganz oder in Teilen bekommen hat (0 = noch nie). */
  rev: number;
  /** Gemischter Stand: was vom Dienst kam und eigene Änderungen. */
  e: CharEntries;
  /** Eigene Änderungen ohne Bestätigung. */
  outbox: CharEntries;
  /** Kennt der Dienst die Figur schon? Sonst geht der nächste push mit „create“. */
  known: boolean;
}

export const hasOutbox = (c: LocalChar): boolean => Object.keys(c.outbox).length > 0;

/** Eigene Änderung einarbeiten: in den Stand und in den Ausgang. */
export function withLocal(c: LocalChar, entries: CharEntries): LocalChar {
  return { ...c, e: mergeEntries(c.e, entries).merged, outbox: mergeEntries(c.outbox, entries).merged };
}

/**
 * Stand vom Dienst einarbeiten. Ein Ausgangseintrag ist erledigt, wenn der Dienst ihn selbst hat (gleicher Stempel)
 * oder später denselben Wert. Hat der Dienst später einen ANDEREN Wert, bleibt der Eintrag im Ausgang: er verliert
 * beim Dienst zwar, aber erst so erfährt der Spielleiter ihn (`lost`) und kann ihn im Verlauf zurückholen.
 */
export function withServer(c: LocalChar | null, m: CharMessage): LocalChar {
  if (!c) return { id: m.char, owner: m.owner, rev: m.rev, e: m.e, outbox: {}, known: true };
  return {
    ...c,
    owner: m.owner,
    rev: Math.max(c.rev, m.rev),
    e: mergeEntries(c.e, m.e).merged,
    outbox: stillOpen(c.outbox, m.e),
    known: true,
  };
}

function stillOpen(outbox: CharEntries, server: CharEntries): CharEntries {
  const out: CharEntries = {};
  for (const [path, entry] of Object.entries(outbox)) {
    const s = server[path];
    const order = s ? compareStamp(s.s, entry.s) : -1;
    const done = s !== undefined && (order === 0 || (order > 0 && sameJson(s.v, entry.v)));
    if (!done) out[path] = entry;
  }
  return out;
}

/**
 * Bestätigung: was der Dienst hat, verlässt den Ausgang. Der Stand (rev) bleibt – dazwischen Gewonnenes anderer kommt
 * erst mit `char`; sonst fehlte es nach dem nächsten sync.
 */
export function withAck(c: LocalChar, a: AckMessage): LocalChar {
  return { ...c, outbox: entriesSince(c.outbox, a.acked), known: true };
}

/**
 * Abgelehnt. Fehlt die Figur beim Dienst ('missing'), geht beim nächsten Mal alles neu hinaus und legt sie wieder an –
 * die Kopie auf dem Gerät gilt. Sonst (zu groß, fremd, zu viele) bleiben die Pfade auf dem Gerät, verlassen aber den
 * Ausgang, damit sie nicht endlos wiederholt werden.
 */
export function withRefused(c: LocalChar, r: RefusedMessage): LocalChar {
  if (r.reason === 'missing') return reupload(c);
  const drop = new Set(r.paths.length ? r.paths : Object.keys(c.outbox));
  const outbox: CharEntries = {};
  for (const [p, entry] of Object.entries(c.outbox)) if (!drop.has(p)) outbox[p] = entry;
  if (r.reason !== 'level') return { ...c, outbox };
  // Aufstieg nicht freigegeben: die abgelehnten Stufen (`lvl/<n>`) verlassen auch den Stand, sonst zeigte das Gerät eine
  // Stufe, die Dienst und Weltwerk nie bekommen. rev 0 holt beim nächsten sync den ganzen Stand (auch einen älteren Wert
  // dieser Pfade). `gm/*` (nur beim Neuanlegen dabei) bleibt: es stammt ohnehin vom Spielleiter.
  const e: CharEntries = {};
  for (const [p, entry] of Object.entries(c.e)) if (!(drop.has(p) && /^lvl\//.test(p))) e[p] = entry;
  return { ...c, e, outbox, rev: 0 };
}

/** Der Dienst kennt die Figur nicht (mehr): alles noch einmal hinaus, mit „create“. */
export function reupload(c: LocalChar): LocalChar {
  return { ...c, known: false, outbox: mergeEntries(c.outbox, c.e).merged };
}

/**
 * Einträge in Stücke teilen, von denen jedes als push unter `limit` Bytes bleibt. Ein einzelner Eintrag über der Grenze
 * bekommt ein eigenes Stück (der Dienst lehnt ihn dann ehrlich ab, statt dass er still fehlt).
 */
export function splitEntries(e: CharEntries, limit = PUSH_LIMIT): CharEntries[] {
  const room = limit - 200; // Platz für {t, char, create, …}
  const out: CharEntries[] = [];
  let cur: CharEntries = {};
  let size = 2;
  for (const [path, entry] of Object.entries(e)) {
    const bytes = jsonBytes(path) + jsonBytes(entry) + 2;
    if (size + bytes > room && Object.keys(cur).length) {
      out.push(cur);
      cur = {};
      size = 2;
    }
    cur[path] = entry;
    size += bytes;
  }
  if (Object.keys(cur).length) out.push(cur);
  return out;
}

/** Die push-Nachrichten für den Ausgang einer Figur (leer, wenn nichts offen ist). */
export function pushesOf(c: LocalChar): PushMessage[] {
  return splitEntries(c.outbox).map((e): PushMessage => (c.known ? { t: 'push', char: c.id, e } : { t: 'push', char: c.id, e, create: true }));
}

/** Spätester Stempel aller Figuren – die Uhr des Geräts muss danach liegen. */
export function latestStamp(chars: readonly LocalChar[]): Stamp | null {
  let best: Stamp | null = null;
  for (const c of chars) {
    for (const entry of Object.values(c.e)) {
      if (!best || compareStamp(entry.s, best) > 0) best = entry.s;
    }
  }
  return best;
}

/** Notfallkopie des Ausgangs einarbeiten (doppelt schadet nicht); fehlt die Figur ganz, entsteht sie aus der Kopie. */
export function withRescued(c: LocalChar | undefined, id: string, item: { owner: string; outbox: CharEntries }): LocalChar {
  if (c) return { ...c, e: mergeEntries(c.e, item.outbox).merged, outbox: mergeEntries(c.outbox, item.outbox).merged };
  return { id, owner: item.owner, rev: 0, e: item.outbox, outbox: item.outbox, known: false };
}

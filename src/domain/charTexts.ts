/**
 * Lange Texte einer Figur (Notizen, Vorgeschichte, Merkmale …) beim Abgleich: verdrängte eigene Texte erkennen und
 * zurückholen, zu lange Texte benennen. Bei Zahlen gilt „zuletzt geändert gilt“; bei Texten soll der Spieler es erfahren.
 */
import { compareStamp, jsonBytes, type CharEntries } from './charDoc';
import { stuckPaths, type LocalChar } from './charOutbox';
import { PUSH_LIMIT, type CharMessage } from './playerProtocol';
import { FEATURE_TEXTS, STORY_TEXTS, type CharChanges } from './sheet';
import { NOTE_KINDS, PLAY } from './sheetPlay';

/** Ein Text, den ein späterer verdrängt hat: ein eigener – oder einer von anderer Stelle, den der eigene ersetzt. */
export interface TextConflict {
  char: string;
  path: string;
  /** Der verdrängte Text. */
  mine: string;
  /** Stammt er von einem anderen Gerät oder vom Spielleiter? Fehlt = von diesem Gerät. */
  other?: true;
}

const LABELS: Readonly<Record<string, string>> = {
  notes: 'Notizen',
  ...Object.fromEntries(NOTE_KINDS.map((k) => [PLAY.note(k.key), k.label])),
  ...Object.fromEntries([...FEATURE_TEXTS, ...STORY_TEXTS].map((t) => [`st/${t.key}`, t.label])),
};

const ownTextOf = (path: string): string | null => /^own\/([^/]+)\/text$/.exec(path)?.[1] ?? null;
/** Text einer Notiz bzw. Quest der Gruppe (domain/group). */
const groupTextOf = (path: string): { head: 'note' | 'quest'; id: string } | null => {
  const m = /^(note|quest)\/([^/]+)\/text$/.exec(path);
  return m ? { head: m[1] as 'note' | 'quest', id: m[2]! } : null;
};
const itemOf = (path: string): string | null => /^inv\/([^/]+)\/note$/.exec(path)?.[1] ?? null;

/** Name eines Textfeldes, wie er im Bogen bzw. in der Gruppe steht; null = kein Textfeld. */
export function textLabel(path: string, e: CharEntries): string | null {
  const known = LABELS[path];
  if (known) return known;
  const own = ownTextOf(path);
  if (own !== null) {
    const title = e[`own/${own}/name`]?.v;
    return `Text zu ${typeof title === 'string' && title.trim() ? title.trim() : 'eigener Aktion'}`;
  }
  const shared = groupTextOf(path);
  if (shared) {
    const title = e[`${shared.head}/${shared.id}/title`]?.v;
    const named = typeof title === 'string' && title.trim() ? `: ${title.trim()}` : '';
    return `${shared.head === 'note' ? 'Gruppennotiz' : 'Quest'}${named}`;
  }
  const item = itemOf(path);
  if (item === null) return null;
  const name = e[`inv/${item}/name`]?.v;
  return `Notiz zu ${typeof name === 'string' && name.trim() ? name.trim() : 'Gegenstand'}`;
}

/** Zeilen aus `mine`, die in `current` fehlen, unten anhängen (nichts wird ersetzt, nichts verdoppelt). */
export function appendText(current: string, mine: string): string {
  const have = new Set(current.split('\n').map((l) => l.trim()));
  const missing = mine.split('\n').filter((l) => l.trim() !== '' && !have.has(l.trim()));
  if (missing.length === 0) return current;
  const base = current.trimEnd();
  return base === '' ? missing.join('\n') : `${base}\n\n${missing.join('\n')}`;
}

/**
 * Zwei gleichzeitig geschriebene Texte zu einem: `now` bleibt, aus `other` kommen die fehlenden Zeilen darunter. Eine Zeile,
 * die nur der Anfang einer anderen ist (jemand tippte noch, alle Sekunden wird gespeichert), geht in der längeren auf.
 */
export function joinTexts(now: string, other: string): string {
  const lines = now.split('\n');
  const rest: string[] = [];
  for (const line of other.split('\n')) {
    const l = line.trim();
    if (l === '' || lines.some((x) => x.trim().startsWith(l))) continue;
    const at = lines.findIndex((x) => x.trim().length > 2 && l.startsWith(x.trim()));
    if (at >= 0) lines[at] = line;
    else rest.push(line);
  }
  return appendText(lines.join('\n'), rest.join('\n'));
}

/**
 * In der Gruppe schreiben alle an denselben Texten: Ein verdrängter kommt gleich unter den jetzigen, statt dass jemand gefragt
 * wird. `rest` = passt zusammen nicht mehr durch die Leitung, darüber entscheidet der Spieler.
 */
export function joinedTexts(list: readonly TextConflict[], textAt: (path: string) => string): { changes: CharChanges; rest: TextConflict[] } {
  const changes: CharChanges = {};
  const rest: TextConflict[] = [];
  for (const c of list) {
    const had = changes[c.path];
    const now = typeof had === 'string' ? had : textAt(c.path);
    const next = joinTexts(now, c.mine);
    if (next === now) continue;
    if (textRoom(next) === 'over') rest.push(c);
    else changes[c.path] = next;
  }
  return { changes, rest };
}

/**
 * Texte, die beim Einarbeiten dieses Standes verloren gingen. Vor withServer aufrufen.
 * - Eigene, die der Dienst noch nicht hat (offen oder zu lang für ihn) und die ein späterer verdrängt.
 * - Umgekehrt: Texte von anderer Stelle, die dieses Gerät beim Schreiben noch nicht kannte (später als `base`) und die
 *   der spätere eigene ersetzt. Der andere hat dort seine Bestätigung längst – nur hier fällt es auf.
 */
export function displacedTexts(c: LocalChar, m: CharMessage): TextConflict[] {
  const out: TextConflict[] = [];
  const stuck: CharEntries = Object.fromEntries(stuckPaths(c).flatMap((p) => (c.e[p] ? [[p, c.e[p]]] : [])));
  for (const [path, own] of Object.entries({ ...c.outbox, ...stuck })) {
    const theirs = m.e[path];
    if (!theirs || typeof own.v !== 'string') continue;
    if (compareStamp(theirs.s, own.s) <= 0) {
      const base = c.base?.[path];
      const news = base !== undefined && compareStamp(theirs.s, base) > 0 && theirs.s.by !== own.s.by;
      if (news && typeof theirs.v === 'string' && textLabel(path, c.e) !== null && appendText(own.v, theirs.v) !== own.v) out.push({ char: c.id, path, mine: theirs.v, other: true });
      continue;
    }
    const shown = c.e[path];
    // Schon früher verdrängt (der Eintrag wartet nur noch auf die Bestätigung): nicht noch einmal melden.
    if (!shown || compareStamp(shown.s, own.s) !== 0 || textLabel(path, c.e) === null) continue;
    const now = typeof theirs.v === 'string' ? theirs.v : '';
    if (appendText(now, own.v) !== now) out.push({ char: c.id, path, mine: own.v });
  }
  return out;
}

/**
 * Texte von anderer Stelle, die eine eigene Änderung ersetzt, obwohl der Spieler sie nicht gesehen hat: `unseen` kam an,
 * während er im Feld schrieb. Vor withLocal aufrufen.
 */
export function unseenTexts(c: LocalChar, changes: CharChanges, unseen: string): TextConflict[] {
  return Object.entries(changes).flatMap(([path, v]): TextConflict[] => {
    const theirs = c.e[path]?.v;
    // Felder zeigen manche Texte ohne Leerraum am Rand.
    if (typeof theirs !== 'string' || theirs.trim() !== unseen.trim() || textLabel(path, c.e) === null) return [];
    const next = typeof v === 'string' ? v : '';
    return appendText(next, theirs) === next ? [] : [{ char: c.id, path, mine: theirs, other: true }];
  });
}

/** Steht jede Zeile von `older` in `text`, vielleicht dort weitergeschrieben? */
function continues(text: string, older: string): boolean {
  const lines = text.split('\n').map((l) => l.trim());
  return older.split('\n').every((l) => lines.some((x) => x.startsWith(l.trim())));
}

const sameField = (a: TextConflict, b: { char: string; path: string }): boolean => a.char === b.char && a.path === b.path;

/** Fehlt vom verdrängten Text noch etwas im jetzigen? Den anderen kann der andere inzwischen selbst weitergeschrieben haben. */
export const stillMissing = (c: TextConflict, now: string): boolean => appendText(now, c.mine) !== now && !(c.other && continues(now, c.mine));

/** Meldungen ergänzen: Wer weiterschreibt, speichert alle paar Sekunden – der spätere Stand ersetzt den angefangenen. */
export function joinConflicts(list: readonly TextConflict[], added: readonly TextConflict[]): TextConflict[] {
  return added.reduce<TextConflict[]>((out, a) => [...out.filter((c) => !(sameField(c, a) && c.other === a.other && continues(a.mine, c.mine))), a], [...list]);
}

/** Verdrängte eigene Texte fallen weg, wenn der Spieler sie gerade im selben Feld weitergeschrieben hat. */
export function withoutContinued(list: readonly TextConflict[], char: string, changes: CharChanges): TextConflict[] {
  return list.filter((c) => {
    const v = c.char === char ? changes[c.path] : undefined;
    return c.other || typeof v !== 'string' || !continues(v, c.mine);
  });
}

/** Reihenfolge der Meldungen: verlorene eigene Texte zuerst, sonst wie gekommen. */
export const byOwnFirst = (list: readonly TextConflict[]): TextConflict[] => [...list.filter((c) => !c.other), ...list.filter((c) => c.other)];

/** Ist ein Text für den Tisch zu lang ('over') oder fast ('near')? Der Dienst nimmt je Änderung PUSH_LIMIT Bytes. */
export function textRoom(text: string): 'ok' | 'near' | 'over' {
  if (text.length * 3 < 50_000) return 'ok';
  const bytes = jsonBytes(text) + 300; // Platz für Pfad und Stempel
  return bytes > PUSH_LIMIT ? 'over' : bytes > 50_000 ? 'near' : 'ok';
}

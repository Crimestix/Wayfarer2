/**
 * Sessions: die Spielabende der Mitschrift. Eine Session beginnt und endet in Weltzeit; solange eine läuft,
 * gehört jede neue Zeile zu ihr (`sessionLog.ts` stempelt sie). Hier stehen die Handgriffe – beginnen, beenden,
 * fortsetzen, benennen, nachtragen, löschen – und der Ausschnitt, den die Mitschrift am Spieltisch zeigt.
 * Reine Rechnung; nichts hiervon ändert eine Seite.
 */
import { dayIndexOf, MINUTES_PER_DAY } from './calendar';
import type { LogEntry, Session, SessionLog } from './sessionLog';

// ── Nachsehen ──────────────────────────────────────────────────────────────

/** Alle Sessions nach Nummer, bei gleicher Nummer nach Beginn. */
export function sessionsSorted(log: SessionLog): Session[] {
  return [...log.sessions].sort((a, b) => a.number - b.number || a.startAt - b.startAt);
}

export const getSession = (log: SessionLog, id: string | null): Session | null => (id === null ? null : log.sessions.find((s) => s.id === id) ?? null);

/** Die laufende Session; null, wenn keine läuft. */
export const runningSession = (log: SessionLog): Session | null => getSession(log, log.runningId);

/** Der Titel ohne die bloße Wiederholung von „Session 12“. */
export function sessionTitle(session: Pick<Session, 'number' | 'title'>): string {
  const title = session.title.trim();
  return title.toLowerCase() === `session ${session.number}` ? '' : title;
}

/** „Session 12 – Titel“ bzw. „Session 12“. */
export function sessionLabel(session: Pick<Session, 'number' | 'title'>): string {
  const title = sessionTitle(session);
  return title ? `Session ${session.number} – ${title}` : `Session ${session.number}`;
}

/** Echtes Datum kurz: „5. 3. 2031“; leer, wenn keines gespeichert ist. */
export function realDateText(realDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(realDate);
  return m ? `${Number(m[3])}. ${Number(m[2])}. ${m[1]}` : '';
}

/** Die Session einer Zeile; null ohne Session (oder wenn es sie nicht mehr gibt). */
export const sessionOfEntry = (log: SessionLog, entry: Pick<LogEntry, 'sessionId'>): Session | null => getSession(log, entry.sessionId);

// ── Beginnen, beenden, fortsetzen ──────────────────────────────────────────

const patch = (log: SessionLog, id: string, change: (s: Session) => Session): SessionLog => {
  const cur = log.sessions.find((s) => s.id === id);
  if (!cur) return log;
  const next = change(cur);
  return next === cur ? log : { ...log, sessions: log.sessions.map((s) => (s.id === id ? next : s)) };
};

/** Die laufende Session beenden: ihr Ende ist die Weltzeit von jetzt. Läuft keine, bleibt alles, wie es ist. */
export function endSession(log: SessionLog, now: number): SessionLog {
  const id = log.runningId;
  if (id === null) return log;
  const ended = patch(log, id, (s) => ({ ...s, endAt: Math.max(s.startAt, Math.round(now)) }));
  return { ...ended, runningId: null };
}

export interface NewSession {
  id: string;
  /** Weltzeit von jetzt. */
  now: number;
  /** Echtes Datum von heute (JJJJ-MM-TT). */
  realDate: string;
  title?: string;
}

/**
 * Eine Session beginnen: Nummer = höchste + 1, leerer Titel, echtes Datum von heute, Beginn = Weltzeit jetzt.
 * Eine laufende wird vorher beendet. Die neue ist danach die laufende.
 */
export function startSession(log: SessionLog, init: NewSession): SessionLog {
  if (log.sessions.some((s) => s.id === init.id)) return log;
  const base = endSession(log, init.now);
  const number = Math.max(0, ...base.sessions.map((s) => s.number)) + 1;
  const session: Session = { id: init.id, number, title: cleanTitle(init.title ?? ''), realDate: init.realDate, startAt: Math.max(0, Math.round(init.now)), endAt: null };
  return { ...base, sessions: [...base.sessions, session], runningId: session.id };
}

/**
 * Eine beendete Session fortsetzen – nach einem versehentlichen Beenden oder einer Pause. Ihr Ende wird gelöscht;
 * eine andere laufende wird vorher beendet. Was seit ihrem Ende ohne Session festgehalten wurde (bis zum Beginn
 * der nächsten Session), gehört danach zu ihr – als wäre sie nie beendet worden.
 */
export function resumeSession(log: SessionLog, id: string, now: number): SessionLog {
  const session = log.sessions.find((s) => s.id === id);
  if (log.runningId === id || !session) return log;
  const base = endSession(log, now);
  const resumed = { ...patch(base, id, (s) => ({ ...s, endAt: null })), runningId: id };
  const from = session.endAt;
  if (from === null) return resumed;
  const known = new Set(base.sessions.map((s) => s.id));
  const until = Math.min(...base.sessions.filter((s) => s.id !== id && s.startAt > session.startAt).map((s) => s.startAt));
  const gap = (e: LogEntry) => (e.sessionId === null || !known.has(e.sessionId)) && e.time >= from && e.time < until;
  return resumed.entries.some(gap) ? { ...resumed, entries: resumed.entries.map((e) => (gap(e) ? { ...e, sessionId: id } : e)) } : resumed;
}

/** Die Session, die sich fortsetzen lässt: die jüngste, solange keine läuft. */
export function resumableSessionId(log: SessionLog): string | null {
  if (runningSession(log)) return null;
  const all = sessionsSorted(log);
  return all[all.length - 1]?.id ?? null;
}

// ── Benennen, datieren ─────────────────────────────────────────────────────

const cleanTitle = (title: string): string => title.replace(/\s+/g, ' ').trim();

/** Titel einer Session setzen; ein leerer Titel nimmt ihn wieder. */
export function retitleSession(log: SessionLog, id: string, title: string): SessionLog {
  const clean = cleanTitle(title);
  return patch(log, id, (s) => (s.title === clean ? s : { ...s, title: clean }));
}

/** Echtes Datum einer Session setzen (JJJJ-MM-TT) oder nehmen (leer). Anderes bleibt ohne Wirkung. */
export function redateSession(log: SessionLog, id: string, realDate: string): SessionLog {
  const clean = realDate.trim();
  if (clean !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(clean)) return log;
  return patch(log, id, (s) => (s.realDate === clean ? s : { ...s, realDate: clean }));
}

// ── Nachtragen, löschen ────────────────────────────────────────────────────

export interface PastSession {
  id: string;
  number: number;
  title?: string;
  realDate?: string;
  startAt: number;
  endAt: number;
}

/**
 * Vorschlag für eine nachgetragene Session: eine Nummer, die es noch nicht gibt – die vor der niedrigsten (auch 0),
 * sonst die kleinste freie; ohne Sessions 1. Beginn einen Tag vor der frühesten, nie nach jetzt.
 */
export function suggestPastSession(log: SessionLog, now: number): { number: number; startAt: number } {
  if (log.sessions.length === 0) return { number: 1, startAt: Math.max(0, now - MINUTES_PER_DAY) };
  const first = log.sessions.reduce((a, b) => (a.startAt <= b.startAt ? a : b));
  const used = new Set(log.sessions.map((s) => s.number));
  let number = Math.min(...used) - 1;
  if (number < 0) for (number = 1; used.has(number); number++);
  return { number, startAt: Math.max(0, Math.min(first.startAt - MINUTES_PER_DAY, now)) };
}

/** Was an einer nachzutragenden Session nicht stimmt; leer, wenn sie angelegt werden kann. */
export function pastSessionProblem(log: SessionLog, input: { number: number; startAt: number | null; endAt: number | null }, now: number): string {
  if (!Number.isInteger(input.number) || input.number < 0) return 'Die Nummer ist keine ganze Zahl.';
  if (log.sessions.some((s) => s.number === input.number)) return `Session ${input.number} gibt es schon.`;
  if (input.startAt === null) return 'Der Beginn ist kein gültiges Datum.';
  if (input.endAt === null) return 'Das Ende ist kein gültiges Datum.';
  if (input.endAt < input.startAt) return 'Das Ende liegt vor dem Beginn.';
  if (input.endAt > now) return 'Eine nachgetragene Session endet nicht in der Zukunft.';
  return '';
}

/**
 * Eine vergangene Session nachtragen. Sie läuft nicht; Zeilen aus ihrem Zeitraum, die noch zu keiner Session
 * gehören, werden ihr zugeordnet. Stimmt etwas nicht (`pastSessionProblem`), bleibt alles, wie es ist.
 */
export function addPastSession(log: SessionLog, input: PastSession, now: number): SessionLog {
  if (log.sessions.some((s) => s.id === input.id) || pastSessionProblem(log, input, now) !== '') return log;
  const session: Session = { id: input.id, number: input.number, title: cleanTitle(input.title ?? ''), realDate: input.realDate ?? '', startAt: Math.round(input.startAt), endAt: Math.round(input.endAt) };
  const known = new Set(log.sessions.map((s) => s.id));
  const free = (e: LogEntry) => (e.sessionId === null || !known.has(e.sessionId)) && e.time >= session.startAt && e.time <= (session.endAt ?? session.startAt);
  return { ...log, sessions: [...log.sessions, session], entries: log.entries.some(free) ? log.entries.map((e) => (free(e) ? { ...e, sessionId: session.id } : e)) : log.entries };
}

/**
 * Eine Session löschen. Was in ihr festgehalten wurde, bleibt in der Mitschrift, gehört dann aber zu keiner
 * Session mehr. Läuft sie gerade, endet sie damit.
 */
export function deleteSession(log: SessionLog, id: string): SessionLog {
  if (!log.sessions.some((s) => s.id === id)) return log;
  return {
    entries: log.entries.some((e) => e.sessionId === id) ? log.entries.map((e) => (e.sessionId === id ? { ...e, sessionId: null } : e)) : log.entries,
    sessions: log.sessions.filter((s) => s.id !== id),
    runningId: log.runningId === id ? null : log.runningId,
    recapHidden: log.recapHidden === id ? null : log.recapHidden,
  };
}

// ── Umfang ─────────────────────────────────────────────────────────────────

export interface SessionSpan {
  session: Session;
  /** Beginn in Weltzeit – die früheste ihrer Zeilen, wenn die vor dem Beginn liegt. */
  from: number;
  /** Ende in Weltzeit; null = die Session läuft noch. */
  to: number | null;
  running: boolean;
  entryCount: number;
}

/** Weltzeit und Umfang jeder Session, nach Nummer sortiert. Ein Durchgang durch die Zeilen. */
export function sessionSpans(log: SessionLog): SessionSpan[] {
  const stats = new Map<string, { min: number; max: number; count: number }>();
  for (const e of log.entries) {
    if (e.sessionId === null) continue;
    const s = stats.get(e.sessionId);
    if (s) {
      s.min = Math.min(s.min, e.time);
      s.max = Math.max(s.max, e.time);
      s.count++;
    } else stats.set(e.sessionId, { min: e.time, max: e.time, count: 1 });
  }
  return sessionsSorted(log).map((session) => {
    const s = stats.get(session.id);
    const running = log.runningId === session.id;
    const end = running ? null : session.endAt ?? session.startAt;
    return { session, from: s ? Math.min(session.startAt, s.min) : session.startAt, to: end === null ? null : s ? Math.max(end, s.max) : end, running, entryCount: s?.count ?? 0 };
  });
}

/** Weltzeit, die eine Session bisher umfasst (bei der laufenden: bis jetzt). */
export function spanDuration(span: SessionSpan, now: number): number {
  return Math.max(0, (span.to ?? Math.max(now, span.from)) - span.from);
}

// ── Mitschrift am Spieltisch ───────────────────────────────────────────────

export interface Journal {
  /** Die laufende Session; null, wenn keine läuft. */
  session: Session | null;
  /** Neueste zuerst, höchstens `limit`. */
  entries: LogEntry[];
  /** Wie viele es insgesamt wären. */
  total: number;
}

/**
 * Die Mitschrift ist die Ansicht der laufenden Session: ihre Zeilen, neueste zuerst. Läuft keine, die letzten
 * Zeilen des ganzen Buches. „Neueste“ heißt: zuletzt festgehalten.
 */
export function journal(log: SessionLog, limit = 60): Journal {
  const session = runningSession(log);
  const all = session ? log.entries.filter((e) => e.sessionId === session.id) : log.entries;
  return { session, entries: all.slice(-Math.max(0, limit)).reverse(), total: all.length };
}

/** „Heute“, „Gestern“, „Vor 5 Tagen“, „Morgen“, „In 2 Tagen“ – Abstand in Welttagen zu heute. */
export function dayWord(diff: number): string {
  if (diff === 0) return 'Heute';
  if (diff === -1) return 'Gestern';
  if (diff === 1) return 'Morgen';
  return diff < 0 ? `Vor ${-diff} Tagen` : `In ${diff} Tagen`;
}

export interface DayGroup<T> {
  /** Tag seit Beginn der Zeitrechnung. */
  day: number;
  /** „Heute“, „Gestern“ … */
  label: string;
  entries: T[];
}

/** Teilt Zeilen in Welttage auf; die Reihenfolge der Zeilen bleibt erhalten. */
export function groupByDay<T extends Pick<LogEntry, 'time'>>(entries: readonly T[], now: number): DayGroup<T>[] {
  const groups: DayGroup<T>[] = [];
  const today = dayIndexOf(now);
  for (const e of entries) {
    const day = dayIndexOf(e.time);
    let group = groups[groups.length - 1];
    if (!group || group.day !== day) {
      group = { day, label: dayWord(day - today), entries: [] };
      groups.push(group);
    }
    group.entries.push(e);
  }
  return groups;
}

// ── „Letztes Mal“ ──────────────────────────────────────────────────────────

/** Die Session vor der mit dieser Nummer – null, wenn es keine gibt. */
export function sessionBefore(log: SessionLog, number: number): Session | null {
  return log.sessions.filter((s) => s.number < number).sort((a, b) => b.number - a.number || b.startAt - a.startAt)[0] ?? null;
}

/** „Letztes Mal“ für die laufende Session ausblenden; `show` holt es zurück. */
export function hideRecap(log: SessionLog, show = false): SessionLog {
  const next = show ? null : log.runningId;
  return next === log.recapHidden ? log : { ...log, recapHidden: next };
}

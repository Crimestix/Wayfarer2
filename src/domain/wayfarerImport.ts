/**
 * Mitschrift aus Wayfarer 1 übernehmen: aus einer Sicherung (`wayfarer-sicherung-….json`) die Spielabende,
 * die Einträge der Chronik und die Notizen der Abende. Reine Daten und Rechnung.
 *
 * Grundsätze:
 * - Nichts Bestehendes wird verändert; es kommt nur etwas dazu.
 * - Erneutes Übernehmen verdoppelt nichts: übernommene Abende und Zeilen tragen eine Kennung, die aus der
 *   Kennung in Wayfarer 1 gebildet ist (`w1-…`), und ein Abend mit gleicher Nummer und gleichem Datum gilt
 *   als schon vorhanden.
 * - Nichts geht verloren: Namen, zu denen es keine Seite gibt, bleiben als „@Name“ im Text stehen.
 */
import type { CalendarDef } from './calendar';
import { reviveCalendar } from './calendar';
import type { LogMark, LogStatus } from './logMarks';
import { isLogMark } from './logMarks';
import { newPage, type IdMaker } from './pages';
import { findLabel, type LogEntry, type LogRef, type Session, type SessionLog } from './sessionLog';
import { formatDuration } from './travel';
import { orderAfterLast } from './tree';
import type { DocNode, Page } from './types';

// ── Sicherung lesen ────────────────────────────────────────────────────────

export const W1_FORMAT = 'wayfarer-sicherung';
export const NOT_A_BACKUP = 'Das ist keine Wayfarer-Sicherung.';
/** Sicherung aus der allerersten Wayfarer-Fassung (vor dem heutigen Format). */
export const OLD_BACKUP = 'Diese Sicherung stammt aus einer sehr alten Wayfarer-Fassung und lässt sich nicht übernehmen.';

/** Ein Spielabend aus Wayfarer 1. */
export interface W1Session {
  id: string;
  number: number;
  title: string;
  realDate: string;
  startAt: number;
  endAt: number | null;
  /** Vorbereitung und Mitschrift des Abends. */
  notes: string;
  /** Rückblick für die Spieler. */
  recap: string;
  /** Notizen aus einer Datei, aus denen der Abend nachgetragen wurde (wörtlich); leer = keine. */
  sourceText: string;
  sourceFile: string;
}

/** Angaben einzelner Arten, soweit sie für einen lesbaren Text gebraucht werden. */
export interface W1Detail {
  travel?: { fromId: string | null; toId: string | null; minutes: number | null };
  attitude?: { fromId: string; toId: string; before: number | null; after: number | null };
  promise?: { due: number | null; done: boolean; failed: boolean; job: boolean };
  fight?: { outcome: string };
  rest?: { long: boolean };
  fate?: { entityId: string; status: string };
  whereabouts?: { entityId: string; placeId: string | null };
  rumor?: { sourceId: string | null; truth: string };
  /** `type`: Beziehungsart aus Wayfarer 1 („knows“, „enemy“ …); `label` gilt nur bei „custom“. */
  bond?: { fromId: string; toId: string; type: string; label: string; ended: boolean };
  condition?: { entityId: string; ended: boolean };
  milestone?: { characterId: string; level: number | null };
  writing?: { title: string };
  /** `minutes`: Tätigkeit einer Teilgruppe mit Dauer; `activities`: was die Gefährten taten. */
  downtime?: { days: number; minutes: number | null; activities: { characterId: string; text: string }[] };
  transformation?: { characterId: string };
  companion?: { entityId: string; ownerId: string | null; joined: boolean };
  /** Handel: Richtung, Käufer (null = die Gruppe), Laden, Waren (Stückpreis in Goldmünzen) und Summe. */
  trade?: {
    direction: 'buy' | 'sell';
    toId: string | null;
    shopId: string | null;
    lines: { entityId: string | null; text: string; qty: number; price: number; unit: string }[];
    total: number;
  };
  /** Gefundener Hinweis eines Fadens. */
  clue?: { threadId: string | null; hintId: string | null };
  /** Enthüllung: aufgedecktes Geheimnis einer Vorbereitung und/oder ein enthüllter Name. */
  reveal?: { prepSecretId: string | null; alias: { entityId: string; name: string } | null };
}

/** Ein Eintrag der Chronik aus Wayfarer 1. */
export interface W1Line {
  id: string;
  kind: string;
  /** Weltzeit (Minuten) – dieselbe Rechnung wie in Weltwerk. */
  at: number;
  sessionId: string | null;
  text: string;
  placeId: string | null;
  refs: string[];
  detail: W1Detail;
  /** Echte Zeit des Eintrags (Millisekunden); 0 = unbekannt. */
  created: number;
}

export interface WayfarerBackup {
  campaignName: string;
  exportedAt: string;
  calendar: CalendarDef | null;
  /** „Heute“ der Welt in Wayfarer 1; null = unbekannt. */
  now: number | null;
  sessions: W1Session[];
  lines: W1Line[];
  /** Namen der Einträge der Welt (Kennung → Name, Zweitnamen und Art, etwa „character“). */
  names: Map<string, W1Name>;
  /** Läden (Kennung → Name, wie Wayfarer 1 ihn zeigt). */
  shops: Map<string, string>;
  /** Fäden (Kennung → Titel und Hinweise). */
  threads: Map<string, { title: string; hints: Map<string, string> }>;
  /** Geheimnisse der Abend-Vorbereitungen (Kennung → Text). */
  secrets: Map<string, string>;
}

export interface W1Name {
  name: string;
  aliases: string[];
  /** Art des Eintrags in Wayfarer 1 („place“, „person“, „character“ …); leer = unbekannt. */
  kind: string;
}

export type ParseResult = { ok: true; backup: WayfarerBackup } | { ok: false; error: string };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const idOf = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const time = (v: unknown): number | null => {
  const n = num(v);
  return n === null ? null : Math.max(0, Math.round(n));
};
const bool = (v: unknown): boolean => v === true;
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.map(idOf).filter((x): x is string => x !== null) : []);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isRecord) : []);
const realMs = (v: unknown): number => {
  const ms = typeof v === 'string' && v !== '' ? Date.parse(v) : NaN;
  return Number.isFinite(ms) ? ms : 0;
};
const REAL_DATE = /^\d{4}-\d{2}-\d{2}$/;

function readSession(r: Record<string, unknown>): W1Session | null {
  const id = idOf(r.id);
  const number = num(r.number);
  if (id === null || number === null) return null;
  const startAt = time(r.startAt) ?? 0;
  const source = isRecord(r.source) ? r.source : null;
  const realDate = text(r.realDate).trim();
  return {
    id,
    number: Math.max(0, Math.round(number)),
    title: text(r.title).trim().replace(/\s+/g, ' '),
    realDate: REAL_DATE.test(realDate) ? realDate : '',
    startAt,
    endAt: r.endAt === null || r.endAt === undefined ? null : Math.max(startAt, time(r.endAt) ?? startAt),
    notes: text(r.notes),
    recap: text(r.recap),
    sourceText: source ? text(source.text) : '',
    sourceFile: source ? text(source.file) : '',
  };
}

function readDetail(r: Record<string, unknown>): W1Detail {
  const d: W1Detail = {};
  const o = (key: string): Record<string, unknown> | null => (isRecord(r[key]) ? (r[key] as Record<string, unknown>) : null);
  const travel = o('travel');
  if (travel) d.travel = { fromId: idOf(travel.fromId), toId: idOf(travel.toId), minutes: time(travel.minutes) };
  const attitude = o('attitude');
  if (attitude && idOf(attitude.fromId) !== null && idOf(attitude.toId) !== null)
    d.attitude = { fromId: idOf(attitude.fromId) as string, toId: idOf(attitude.toId) as string, before: num(attitude.before), after: num(attitude.after) };
  const promise = o('promise');
  if (promise) d.promise = { due: time(promise.due), done: bool(promise.done), failed: bool(promise.failed), job: promise.sort === 'job' };
  const fight = o('fight');
  if (fight) d.fight = { outcome: text(fight.outcome) };
  const rest = o('rest');
  if (rest) d.rest = { long: bool(rest.long) };
  const fate = o('fate');
  if (fate && idOf(fate.entityId) !== null) d.fate = { entityId: idOf(fate.entityId) as string, status: text(fate.status) };
  const where = o('whereabouts');
  if (where && idOf(where.entityId) !== null) d.whereabouts = { entityId: idOf(where.entityId) as string, placeId: idOf(where.placeId) };
  const rumor = o('rumor');
  if (rumor) d.rumor = { sourceId: idOf(rumor.sourceId), truth: text(rumor.truth) };
  const bond = o('bond');
  if (bond && idOf(bond.fromId) !== null && idOf(bond.toId) !== null)
    d.bond = {
      fromId: idOf(bond.fromId) as string,
      toId: idOf(bond.toId) as string,
      type: text(bond.type).trim() || 'knows',
      label: text(bond.label).trim(),
      ended: bool(bond.ended),
    };
  const condition = o('condition');
  if (condition && idOf(condition.entityId) !== null) d.condition = { entityId: idOf(condition.entityId) as string, ended: bool(condition.ended) };
  const milestone = o('milestone');
  if (milestone && idOf(milestone.characterId) !== null) d.milestone = { characterId: idOf(milestone.characterId) as string, level: num(milestone.level) };
  const writing = o('writing');
  if (writing) d.writing = { title: text(writing.title).trim() };
  const downtime = o('downtime');
  if (downtime) {
    const minutes = time(downtime.minutes);
    d.downtime = {
      days: Math.max(0, Math.round(num(downtime.days) ?? 0)),
      minutes: minutes !== null && minutes > 0 ? minutes : null,
      activities: list(downtime.activities)
        .map((a) => ({ characterId: idOf(a.characterId), text: text(a.text).trim() }))
        .filter((a): a is { characterId: string; text: string } => a.characterId !== null),
    };
  }
  const trade = o('trade');
  if (trade)
    d.trade = {
      direction: trade.direction === 'sell' ? 'sell' : 'buy',
      toId: idOf(trade.toId),
      shopId: idOf(trade.shopId),
      lines: list(trade.lines).map((t) => ({
        entityId: idOf(t.entityId),
        text: text(t.text).trim(),
        qty: Math.max(1, Math.round(num(t.qty) ?? 1)),
        price: Math.max(0, num(t.price) ?? 0),
        unit: text(t.unit).trim(),
      })),
      total: Math.max(0, num(trade.total) ?? 0),
    };
  const clue = o('clue');
  if (clue) d.clue = { threadId: idOf(clue.threadId), hintId: idOf(clue.hintId) };
  const reveal = o('reveal');
  if (reveal) {
    const alias = isRecord(reveal.alias) ? reveal.alias : null;
    const aliasId = alias ? idOf(alias.entityId) : null;
    const aliasName = alias ? text(alias.name).trim() : '';
    d.reveal = { prepSecretId: idOf(reveal.prepSecretId), alias: aliasId !== null && aliasName !== '' ? { entityId: aliasId, name: aliasName } : null };
  }
  const transformation = o('transformation');
  if (transformation && idOf(transformation.characterId) !== null) d.transformation = { characterId: idOf(transformation.characterId) as string };
  const companion = o('companion');
  if (companion && idOf(companion.entityId) !== null)
    d.companion = { entityId: idOf(companion.entityId) as string, ownerId: idOf(companion.ownerId), joined: companion.joined !== false };
  return d;
}

function readLine(r: Record<string, unknown>): W1Line | null {
  const id = idOf(r.id);
  if (id === null) return null;
  return {
    id,
    kind: typeof r.kind === 'string' ? r.kind : 'note',
    at: time(r.at) ?? 0,
    sessionId: idOf(r.sessionId),
    text: text(r.text).trim(),
    placeId: idOf(r.placeId),
    refs: ids(r.refs),
    detail: readDetail(r),
    created: realMs(r.created),
  };
}

/**
 * Liest eine Sicherung aus Wayfarer 1 – auch ältere, denen einzelne Bereiche oder Angaben fehlen. Was sich nicht
 * lesen lässt, fällt einzeln weg; nur wenn die Datei gar keine Sicherung ist, gibt es einen Fehler.
 */
export function parseWayfarerBackup(raw: unknown): ParseResult {
  if (isRecord(raw) && raw.format !== W1_FORMAT && raw.version === 1 && (Array.isArray(raw.notes) || Array.isArray(raw.events)))
    return { ok: false, error: OLD_BACKUP };
  if (!isRecord(raw) || raw.format !== W1_FORMAT) return { ok: false, error: NOT_A_BACKUP };
  const campaign = isRecord(raw.campaign) ? raw.campaign : {};
  const state = isRecord(raw.state) ? raw.state : {};
  const seenSessions = new Set<string>();
  const sessions: W1Session[] = [];
  for (const r of list(raw.sessions)) {
    const s = readSession(r);
    if (s && !seenSessions.has(s.id)) {
      seenSessions.add(s.id);
      sessions.push(s);
    }
  }
  const seenLines = new Set<string>();
  const lines: W1Line[] = [];
  for (const r of list(raw.chronicle)) {
    const l = readLine(r);
    if (l && !seenLines.has(l.id)) {
      seenLines.add(l.id);
      lines.push(l);
    }
  }
  const names = new Map<string, W1Name>();
  for (const r of list(raw.entities)) {
    const id = idOf(r.id);
    const name = text(r.name).trim();
    if (id === null || name === '') continue;
    const aliases = Array.isArray(r.aliases) ? r.aliases.map(text).map((a) => a.trim()).filter((a) => a !== '') : [];
    names.set(id, { name, aliases, kind: text(r.kind) });
  }
  // Läden heißen wie in Wayfarer 1: eigener Name, sonst Art und Händler, sonst „Laden“.
  const shops = new Map<string, string>();
  for (const r of list(raw.shops)) {
    const id = idOf(r.id);
    if (id === null) continue;
    const keeperId = idOf(r.keeperId);
    const keeper = keeperId !== null ? names.get(keeperId)?.name ?? '' : '';
    shops.set(id, text(r.title).trim() || [text(r.kind).trim(), keeper].filter((s) => s !== '').join(' · ') || 'Laden');
  }
  const threads = new Map<string, { title: string; hints: Map<string, string> }>();
  for (const r of list(raw.threads)) {
    const id = idOf(r.id);
    if (id === null) continue;
    const hints = new Map<string, string>();
    for (const h of list(r.hints)) {
      const hintId = idOf(h.id);
      if (hintId !== null) hints.set(hintId, text(h.text).trim());
    }
    threads.set(id, { title: text(r.title).trim(), hints });
  }
  const secrets = new Map<string, string>();
  for (const prep of list(raw.preps))
    for (const s of list(prep.secrets)) {
      const secretId = idOf(s.id);
      if (secretId !== null) secrets.set(secretId, text(s.text).trim());
    }
  return {
    ok: true,
    backup: {
      campaignName: text(campaign.name).trim(),
      exportedAt: text(raw.exportedAt),
      calendar: reviveCalendar(campaign.calendar),
      now: time(state.now),
      sessions,
      lines,
      names,
      shops,
      threads,
      secrets,
    },
  };
}

// ── Kalender vergleichen ───────────────────────────────────────────────────

/** Passt der Kalender aus Wayfarer 1 zu dem in Weltwerk? */
export type CalendarMatch = 'same' | 'none-in-weltwerk' | 'none-in-backup' | 'different';

export function compareCalendars(w1: CalendarDef | null, w2: CalendarDef | null): CalendarMatch {
  if (w1 === null) return 'none-in-backup';
  if (w2 === null) return 'none-in-weltwerk';
  if (w1.leapRule !== w2.leapRule || w1.months.length !== w2.months.length) return 'different';
  const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase('de') === b.trim().toLocaleLowerCase('de');
  const months = w1.months.every((m, i) => {
    const o = w2.months[i];
    return o !== undefined && o.days === m.days && o.leapDays === m.leapDays && sameName(o.name, m.name);
  });
  // Das angezeigte Jahr hängt an der ersten Zeitrechnung (Jahr − offset).
  const years = (w1.eras[0]?.offset ?? 0) === (w2.eras[0]?.offset ?? 0);
  // Wochentage: dieselben Namen und derselbe Wochentag für Tag 0.
  const weekdayOfZero = (c: CalendarDef) => {
    const n = Math.max(1, c.weekdays.length);
    return (((c.weekdayAnchor.weekday - c.weekdayAnchor.day) % n) + n) % n;
  };
  const weekdays =
    w1.weekdays.length === w2.weekdays.length &&
    w1.weekdays.every((d, i) => sameName(d, w2.weekdays[i] ?? '')) &&
    (w1.weekdays.length === 0 || weekdayOfZero(w1) === weekdayOfZero(w2));
  return months && years && weekdays ? 'same' : 'different';
}

// ── Plan ───────────────────────────────────────────────────────────────────

/** Titel der Seite der Geschichte, unter der die Notizen der Abende stehen. */
export const NOTES_PARENT_TITLE = 'Mitschrift aus Wayfarer';
/** „w1-…“: Kennung eines übernommenen Abends, einer Zeile oder einer Notizseite. */
export const w1SessionId = (id: string): string => `w1-${id}`;
export const w1LineId = (id: string): string => `w1-${id}`;
export const w1PageId = (sessionId: string): string => `w1-abend-${sessionId}`;

/** „Abend 3 – Der Markt“, ohne Titel „Abend 3“. */
export const eveningTitle = (s: Pick<W1Session, 'number' | 'title'>): string => (s.title ? `Abend ${s.number} – ${s.title}` : `Abend ${s.number}`);

export interface ImportCounts {
  /** Neue Abende. */
  evenings: number;
  /** Neue Zeilen der Mitschrift. */
  lines: number;
  /** Neue Seiten für die Notizen der Abende (ohne die übergeordnete Seite). */
  pages: number;
  /** Verknüpfungen von Zeilen mit Seiten. */
  linked: number;
  /** Schon vorhanden und daher ausgelassen. */
  skippedEvenings: number;
  skippedLines: number;
  skippedPages: number;
  /** Davon: Seiten der Abende, die im Papierkorb liegen (sie kommen nicht neu, lassen sich aber wiederherstellen). */
  trashedPages: number;
}

export interface ImportPlan {
  sessions: Session[];
  entries: LogEntry[];
  /** Neue Seiten: zuerst ggf. die übergeordnete, dann die Abende. */
  pages: Page[];
  /** Die übergeordnete Seite, wenn sie neu angelegt wird; sonst null (vorhandene wird genutzt oder keine nötig). */
  parentCreated: string | null;
  counts: ImportCounts;
  /** Namen ohne passende Seite (höchstens zehn) und wie viele es insgesamt sind. */
  unmatched: string[];
  unmatchedTotal: number;
  /** Nummern neuer Abende, die es in Weltwerk schon (mit anderem Datum) gibt. */
  numberClashes: number[];
  calendar: CalendarMatch;
}

export interface ImportContext {
  log: SessionLog;
  pages: readonly Page[];
  calendar: CalendarDef | null;
}

const fold = (s: string): string => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('de');

/** Seiten nach Titel und Zweitnamen; der Titel geht vor, Vorlagen und Papierkorb zählen nicht. */
function pageIndex(pages: readonly Page[]): Map<string, string> {
  const live = pages.filter((p) => p.deletedAt === null && !p.isTemplate);
  const out = new Map<string, string>();
  for (const p of live) {
    const k = fold(p.title);
    if (k !== '' && !out.has(k)) out.set(k, p.id);
  }
  for (const p of live)
    for (const a of p.aliases) {
      const k = fold(a);
      if (k !== '' && !out.has(k)) out.set(k, p.id);
    }
  return out;
}

const ATTITUDES: Record<string, string> = {
  '-5': 'Todfeind', '-4': 'Hasserfüllt', '-3': 'Feindselig', '-2': 'Ablehnend', '-1': 'Misstrauisch',
  '0': 'Neutral', '1': 'Aufgeschlossen', '2': 'Wohlgesonnen', '3': 'Befreundet', '4': 'Treu', '5': 'Ergeben',
};
const attitudeWord = (v: number | null): string => (v === null ? 'unbekannt' : ATTITUDES[String(v)] ?? String(v));
const FIGHT: Record<string, string> = { won: 'gewonnen', lost: 'verloren', fled: 'geflohen', truce: 'Waffenruhe' };
const FATE: Record<string, string> = { alive: 'lebt', dead: 'tot', missing: 'verschollen', unknown: 'ungewiss' };
const RUMOR: Record<string, string> = { unchecked: 'ungeprüft', true: 'stimmt', false: 'falsch' };
const PARTY = 'party';
/** Beziehungsarten aus Wayfarer 1, aus Sicht der ersten Seite („A kennt B“). */
const RELATION: Record<string, string> = {
  knows: 'kennt', friend: 'befreundet mit', ally: 'verbündet mit', family: 'verwandt mit', lover: 'liiert mit', mentor: 'lehrt',
  rival: 'rivalisiert mit', enemy: 'verfeindet mit', fears: 'fürchtet', seeks: 'sucht', owes: 'steht in der Schuld von',
  serves: 'dient', leads: 'führt', member: 'gehört zu', employs: 'beschäftigt', rules: 'herrscht über', resides: 'wirkt in',
  owns: 'besitzt', borders: 'grenzt an', trades: 'treibt Handel mit', 'seat-of': 'ist Sitz von', speaks: 'spricht',
  writes: 'schreibt', 'has-ability': 'verfügt über', practises: 'übt aus', companion: 'begleitet', persona: 'ist die zweite Gestalt von',
};
const relationWord = (type: string, label: string): string => (type !== 'custom' && RELATION[type]) || label || 'verbunden mit';

/** Goldbetrag wie in Wayfarer 1: „2 GM“, unter einem Gold „5 SM“ oder „3 KM“. */
export function priceText(gold: number): string {
  const value = Math.round(gold * 100) / 100;
  if (value >= 1 || value === 0) return `${value.toLocaleString('de-DE')} GM`;
  const copper = Math.round(value * 100);
  return copper % 10 === 0 ? `${copper / 10} SM` : `${copper} KM`;
}

const MEASURE_PLURAL: Record<string, string> = { Tag: 'Tage', Nacht: 'Nächte', Monat: 'Monate' };
/** Menge einer Ware wie in Wayfarer 1: „2× Seil“, „20 Pfund Salz“, „3 Kisten Äpfel“, eins ohne Einheit nur der Name. */
export function amountText(qty: number, what: string, unit: string): string {
  const measure = unit.replace(/^je\s+/i, '').trim();
  if (measure) {
    const after = qty === 1 || measure.includes(' ') ? measure : MEASURE_PLURAL[measure] ?? (/[^e]e$/.test(measure) ? `${measure}n` : measure);
    return `${qty.toLocaleString('de-DE')} ${after} ${what}`;
  }
  return qty > 1 ? `${qty}× ${what}` : what;
}

/** Marken, deren Kopfzeile in Weltwerk aus den verknüpften Seiten entsteht („Begegnung mit …“). */
const HEAD_FROM_PAGES = new Set<string>(['meeting', 'fight', 'wish', 'knowledge', 'discovery']);

/** Was buildLine aus der Sicherung nachschlägt. */
interface Lookup {
  name(id: string): string;
  /** Art des Eintrags in Wayfarer 1; leer = unbekannt. */
  kind(id: string): string;
  shop(id: string): string | null;
  thread(id: string): { title: string; hints: Map<string, string> } | null;
  secret(id: string): string | null;
}

/** Arten aus Wayfarer 1, die in Weltwerk gleich heißen. */
const SAME_MARK = new Set<string>([
  'meeting', 'decision', 'fight', 'rest', 'downtime', 'quote', 'change', 'fate', 'whereabouts', 'discovery', 'rumor', 'lore',
  'promise', 'attitude', 'bond', 'loot', 'trade', 'condition', 'milestone', 'wish', 'transformation', 'companion',
  'clue', 'reveal', 'knowledge', 'writing', 'guess',
]);

/** Art der Zeile in Weltwerk: dieselbe Art, wo es sie gibt; sonst Notiz. */
export function markOfKind(kind: string): LogMark | null {
  return SAME_MARK.has(kind) && isLogMark(kind) ? kind : null;
}

interface Built {
  kind: LogEntry['kind'];
  text: string;
  mark: LogMark | null;
  status: LogStatus | null;
  /** Wayfarer-Kennungen, deren Namen in der Kopfzeile stehen oder die beteiligt sind. */
  involved: string[];
  pageOf: string | null;
  minutes: number | null;
  due: number | null;
  edited: boolean;
}

/** Eine Zeile aus Wayfarer 1 als Text und Art in Weltwerk. */
function buildLine(l: W1Line, look: Lookup): Built {
  const d = l.detail;
  const name = (id: string) => look.name(id);
  const join = (head: string, body: string) => (head && body ? `${head}. ${body}` : head || body);
  const involved = [...l.refs];
  const add = (...more: (string | null | undefined)[]) => {
    for (const id of more) if (id) involved.push(id);
  };
  const out: Built = { kind: 'note', text: l.text, mark: markOfKind(l.kind), status: null, involved, pageOf: null, minutes: null, due: null, edited: false };
  switch (l.kind) {
    case 'travel': {
      const to = d.travel?.toId ?? null;
      const from = d.travel?.fromId ?? null;
      add(to, from);
      const minutes = d.travel?.minutes ?? null;
      const head = to
        ? `Reise nach ${name(to)}${from ? ` (von ${name(from)})` : ''}${minutes ? `, ${formatDuration(minutes)}` : ''}`
        : from
          ? `Aufbruch aus ${name(from)}`
          : 'Die Gruppe bricht auf';
      // „geändert“, damit die Zeile ihren ganzen Text zeigt (sonst stünde nur die Dauer unter „Ankunft: …“).
      return { ...out, kind: 'travel', text: join(head, l.text), pageOf: to, minutes, edited: true };
    }
    case 'event':
      return { ...out, kind: 'event', text: `Ereignis beginnt: ${l.text || 'Termin'}` };
    case 'attitude': {
      const a = d.attitude;
      if (!a) return out;
      add(a.fromId, a.toId);
      const toward = a.toId === PARTY ? 'der Gruppe' : name(a.toId);
      return { ...out, text: join(`${name(a.fromId)} gegenüber ${toward}: ${attitudeWord(a.before)} → ${attitudeWord(a.after)}`, l.text) };
    }
    case 'promise': {
      const p = d.promise;
      const status: LogStatus = p?.done ? (p.failed ? 'no' : 'yes') : 'open';
      const client = l.refs.find((id) => id !== l.placeId && id !== PARTY);
      const head = p?.job ? (client ? `Auftrag von ${name(client)}` : 'Auftrag') : '';
      return { ...out, text: join(head, l.text), status, due: p?.due ?? null };
    }
    case 'fight': {
      const outcome = FIGHT[d.fight?.outcome ?? ''];
      return { ...out, text: outcome ? join(l.text, `Ausgang: ${outcome}`) : l.text };
    }
    case 'rest':
      return { ...out, text: join(d.rest ? (d.rest.long ? 'Lange Rast' : 'Kurze Rast') : '', l.text) };
    case 'fate': {
      const f = d.fate;
      if (!f) return out;
      add(f.entityId);
      return { ...out, text: join(`${name(f.entityId)}: ${FATE[f.status] ?? f.status}`, l.text) };
    }
    case 'whereabouts': {
      const w = d.whereabouts;
      if (!w) return out;
      add(w.entityId, w.placeId);
      // Ohne Ort: ein Gefährte ist wieder bei der Gruppe, alle anderen sind unbekannt wo.
      const where = w.placeId ? name(w.placeId) : look.kind(w.entityId) === 'character' ? 'wieder bei der Gruppe' : 'unbekannt';
      return { ...out, text: join(`${name(w.entityId)} → ${where}`, l.text) };
    }
    case 'rumor': {
      const truth = d.rumor?.truth ?? 'unchecked';
      const source = d.rumor?.sourceId ?? null;
      add(source);
      const status: LogStatus = truth === 'true' ? 'yes' : truth === 'false' ? 'no' : 'open';
      const head = source ? `Gerücht von ${name(source)}` : '';
      return { ...out, text: join(head, l.text) || `Gerücht · ${RUMOR[truth] ?? 'ungeprüft'}`, status };
    }
    case 'bond': {
      const b = d.bond;
      if (!b) return out;
      add(b.fromId, b.toId);
      const line = `${name(b.fromId)} ${relationWord(b.type, b.label)} ${name(b.toId)}`;
      return { ...out, text: join(b.ended ? `Beziehung beendet: ${line}` : `Beziehung: ${line}`, l.text) };
    }
    case 'condition': {
      const c = d.condition;
      if (!c) return out;
      add(c.entityId);
      return { ...out, text: join(c.ended ? `Zustand von ${name(c.entityId)} aufgehoben` : `Zustand von ${name(c.entityId)}`, l.text) };
    }
    case 'milestone': {
      const m = d.milestone;
      if (!m) return out;
      add(m.characterId);
      return { ...out, text: join(m.level !== null ? `${name(m.characterId)} erreicht Stufe ${m.level}` : `Meilenstein für ${name(m.characterId)}`, l.text) };
    }
    case 'writing':
      return { ...out, text: d.writing?.title ? `Schriftstück „${d.writing.title}“\n${l.text}`.trim() : l.text };
    case 'downtime': {
      const dt = d.downtime;
      const days = dt?.days ?? 0;
      const head =
        dt && dt.minutes !== null ? `Freie Zeit: ${formatDuration(dt.minutes)}` : days > 0 ? `Freie Zeit: ${days === 1 ? '1 Tag' : `${days} Tage`}` : '';
      // Was jeder Gefährte in der Zeit tat, je eine Zeile „Name: Tätigkeit“.
      const acts = (dt?.activities ?? []).map((a) => {
        add(a.characterId);
        return a.text ? `${name(a.characterId)}: ${a.text}` : '';
      });
      return { ...out, text: [join(head, l.text), ...acts].filter((s) => s !== '').join('\n') };
    }
    case 'trade': {
      const t = d.trade;
      if (!t) return out;
      add(t.toId);
      const who = t.toId && t.toId !== PARTY ? name(t.toId) : 'Die Gruppe';
      const shop = t.shopId ? look.shop(t.shopId) : null;
      const at = shop ? ` ${t.direction === 'buy' ? 'bei' : 'an'} ${shop}` : '';
      const verb = t.direction === 'buy' ? 'kauft' : 'verkauft';
      const goods = t.lines
        .map((g) => {
          add(g.entityId);
          const what = g.text || (g.entityId ? name(g.entityId) : '');
          return what ? amountText(g.qty, what, g.unit) : '';
        })
        .filter((s) => s !== '')
        .join(', ');
      return { ...out, text: join(`${who} ${verb}${at}${goods ? `: ${goods}` : ''} · ${priceText(t.total)}`, l.text) };
    }
    case 'clue': {
      const c = d.clue;
      const thread = c?.threadId ? look.thread(c.threadId) : null;
      const hint = thread && c?.hintId ? thread.hints.get(c.hintId) ?? '' : '';
      const head = thread ? (hint ? `Hinweis gefunden: ${hint}${thread.title ? ` (${thread.title})` : ''}` : thread.title ? `Hinweis gefunden zu: ${thread.title}` : '') : '';
      return { ...out, text: join(head, l.text) };
    }
    case 'reveal': {
      const r = d.reveal;
      if (!r) return out;
      if (r.alias) add(r.alias.entityId);
      const named = r.alias ? `${name(r.alias.entityId)} heißt auch „${r.alias.name}“` : '';
      const secret = r.prepSecretId ? look.secret(r.prepSecretId) : null;
      const head = secret ? (named ? `Aufgedeckt: ${secret} · ${named}` : `Aufgedeckt: ${secret}`) : named;
      return { ...out, text: join(head, l.text) };
    }
    case 'transformation': {
      const t = d.transformation;
      if (!t) return out;
      add(t.characterId);
      return { ...out, text: join(`Wandlung: ${name(t.characterId)}`, l.text) };
    }
    case 'companion': {
      const c = d.companion;
      if (!c) return out;
      add(c.entityId, c.ownerId);
      const owner = c.ownerId && c.ownerId !== PARTY ? name(c.ownerId) : 'die Gruppe';
      return { ...out, text: join(c.joined ? `${name(c.entityId)} begleitet ${owner}` : `${name(c.entityId)} verlässt ${owner}`, l.text) };
    }
    default:
      return out;
  }
}

/** Text eines Abends als Seite: Absätze, „- “-Zeilen als Liste, „#“-Zeilen als Überschrift. */
export function textToDoc(source: string): DocNode[] {
  const out: DocNode[] = [];
  let items: DocNode[] = [];
  const para = (t: string): DocNode => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
  const flush = () => {
    if (items.length > 0) out.push({ type: 'bulletList', content: items });
    items = [];
  };
  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    if (line.trim() === '') {
      flush();
      continue;
    }
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    if (bullet && (bullet[1] ?? '').trim() !== '') {
      items.push({ type: 'listItem', content: [para((bullet[1] as string).trim())] });
      continue;
    }
    flush();
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading && (heading[2] ?? '').trim() !== '') {
      // Der Editor kennt Ebenen 1–3; Ebene 2 trägt die Abschnitte („Rückblick“), tiefere werden 3.
      out.push({ type: 'heading', attrs: { level: Math.min(3, Math.max(2, (heading[1] as string).length + 1)) }, content: [{ type: 'text', text: (heading[2] as string).trim() }] });
      continue;
    }
    out.push(para(line.trim()));
  }
  flush();
  return out;
}

/** Inhalt der Seite eines Abends; null, wenn der Abend keine Notizen hat. */
export function eveningDoc(s: Pick<W1Session, 'notes' | 'recap' | 'sourceText' | 'sourceFile'>): DocNode | null {
  const heading = (t: string): DocNode => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: t }] });
  const notes = textToDoc(s.notes);
  const recap = textToDoc(s.recap);
  const source = s.sourceText.trim() !== '' && s.sourceText.trim() !== s.notes.trim() ? textToDoc(s.sourceText) : [];
  if (notes.length + recap.length + source.length === 0) return null;
  const content: DocNode[] = [...notes];
  if (recap.length > 0) content.push(heading('Rückblick'), ...recap);
  if (source.length > 0) content.push(heading(s.sourceFile.trim() ? `Notizen aus „${s.sourceFile.trim()}“` : 'Notizen aus der Datei'), ...source);
  return { type: 'doc', content };
}

/**
 * Was beim Übernehmen dazukäme – ohne etwas zu ändern. `makeId` für die übergeordnete Seite, `now` = echte Zeit.
 */
export function planImport(backup: WayfarerBackup, ctx: ImportContext, makeId: IdMaker, now: number): ImportPlan {
  const pageOfName = pageIndex(ctx.pages);
  const existingIds = new Set(ctx.log.entries.map((e) => e.id));
  const sessionById = new Map(ctx.log.sessions.map((s) => [s.id, s]));

  // Abende: schon vorhanden (gleiche Kennung oder gleiche Nummer mit gleichem Datum) → deren Kennung nutzen.
  const sessionMap = new Map<string, string>();
  const sessions: Session[] = [];
  const numberClashes = new Set<number>();
  let skippedEvenings = 0;
  for (const s of [...backup.sessions].sort((a, b) => a.number - b.number || a.startAt - b.startAt)) {
    const own = w1SessionId(s.id);
    const twin = sessionById.get(own) ?? ctx.log.sessions.find((o) => o.number === s.number && o.realDate === s.realDate);
    if (twin) {
      sessionMap.set(s.id, twin.id);
      skippedEvenings++;
      continue;
    }
    if (ctx.log.sessions.some((o) => o.number === s.number)) numberClashes.add(s.number);
    sessionMap.set(s.id, own);
    sessions.push({ id: own, number: s.number, title: s.title, realDate: s.realDate, startAt: s.startAt, endAt: s.endAt });
  }

  // Zeilen.
  const look: Lookup = {
    name: (id) => (id === PARTY ? 'die Gruppe' : backup.names.get(id)?.name ?? 'Unbekannt'),
    kind: (id) => backup.names.get(id)?.kind ?? '',
    shop: (id) => backup.shops.get(id) ?? null,
    thread: (id) => backup.threads.get(id) ?? null,
    secret: (id) => backup.secrets.get(id) ?? null,
  };
  const pageFor = (w1Id: string): string | null => {
    const n = backup.names.get(w1Id);
    if (!n) return null;
    for (const candidate of [n.name, ...n.aliases]) {
      const hit = pageOfName.get(fold(candidate));
      if (hit) return hit;
    }
    return null;
  };
  const realOfSession = new Map(backup.sessions.map((s) => [s.id, s.realDate ? Date.parse(`${s.realDate}T20:00:00`) : 0]));
  const unmatched = new Map<string, string>();
  let linked = 0;
  let skippedLines = 0;
  const entries: LogEntry[] = [];
  const ordered = [...backup.lines].sort((a, b) => a.at - b.at || a.created - b.created);
  for (const l of ordered) {
    const id = w1LineId(l.id);
    if (existingIds.has(id)) {
      skippedLines++;
      continue;
    }
    const built = buildLine(l, look);
    let body = built.text.trim();
    const refs: LogRef[] = [];
    const pages: string[] = [];
    const missing: string[] = [];
    const involved = [...new Set([...built.involved, ...(l.placeId ? [l.placeId] : [])])].filter((x) => x !== PARTY);
    // Ohne Text: Wie Wayfarer 1 die Kopfzeile aus den Beteiligten baute, stehen ihre Namen als Text da – außer
    // Weltwerk baut die Kopfzeile selbst aus den Seiten („Begegnung mit …“, „Kampf“).
    const headFromPages =
      built.kind === 'note' &&
      built.mark !== null &&
      (built.mark === 'fight' || (HEAD_FROM_PAGES.has(built.mark) && involved.some((x) => pageFor(x) !== null)));
    if (body === '' && built.kind === 'note' && !headFromPages)
      body = [...new Set(involved.map((x) => backup.names.get(x)?.name ?? '').filter((s) => s !== ''))].join(', ');
    for (const w1Id of involved) {
      const n = backup.names.get(w1Id);
      if (!n) continue;
      const pageId = pageFor(w1Id);
      const label = [n.name, ...n.aliases].find((c) => findLabel(body, c) >= 0) ?? null;
      if (pageId === null) {
        if (label === null) missing.push(n.name);
        unmatched.set(fold(n.name), n.name);
        continue;
      }
      if (refs.some((r) => r.pageId === pageId) || pages.includes(pageId)) continue;
      if (label !== null && !refs.some((r) => r.label === label)) refs.push({ pageId, label });
      else pages.push(pageId);
      linked++;
    }
    if (missing.length > 0) body = `${body}${body ? ' · ' : ''}${missing.map((m) => `@${m}`).join(' ')}`;
    if (body === '' && built.kind === 'note' && !headFromPages) body = '(ohne Text)';
    const placeId = l.placeId ? pageFor(l.placeId) : null;
    const pageOf = built.pageOf ? pageFor(built.pageOf) : null;
    const sessionId = l.sessionId ? sessionMap.get(l.sessionId) ?? null : null;
    const at = l.created || (l.sessionId ? realOfSession.get(l.sessionId) ?? 0 : 0) || 0;
    entries.push({
      id,
      kind: built.kind,
      text: body,
      time: l.at,
      at: Number.isFinite(at) ? at : 0,
      pageId: pageOf,
      minutes: built.minutes,
      clockId: null,
      eventId: null,
      auto: false,
      edited: built.edited,
      undone: false,
      mark: built.kind === 'note' ? built.mark : null,
      status: built.kind === 'note' && (built.mark === 'promise' || built.mark === 'rumor') ? built.status ?? 'open' : null,
      refs,
      pages: pages.filter((p) => p !== pageOf),
      sessionId,
      placeId,
      due: built.kind === 'note' && built.mark === 'promise' ? built.due : null,
    });
  }

  // Seiten für die Notizen der Abende.
  const pagesOut: Page[] = [];
  let parentCreated: string | null = null;
  let skippedPages = 0;
  let trashedPages = 0;
  const pageById = new Map(ctx.pages.map((p) => [p.id, p]));
  const evenings: { s: W1Session; doc: DocNode }[] = [];
  for (const s of [...backup.sessions].sort((a, b) => a.number - b.number || a.startAt - b.startAt)) {
    const doc = eveningDoc(s);
    if (!doc) continue;
    const there = pageById.get(w1PageId(s.id));
    if (there) {
      // Die Kennung ist fest; liegt die Seite im Papierkorb, kommt sie nicht doppelt, der Dialog sagt es aber.
      skippedPages++;
      if (there.deletedAt !== null) trashedPages++;
      continue;
    }
    evenings.push({ s, doc });
  }
  if (evenings.length > 0) {
    const liveStory = ctx.pages.filter((p) => p.story && !p.isTemplate && p.deletedAt === null);
    const storyRoots = liveStory.filter((p) => p.parentId === null);
    // Die Seite, unter der schon übernommene Abende stehen – wohin sie auch verschoben wurde; sonst eine mit dem Titel.
    const liveById = new Map(liveStory.map((p) => [p.id, p]));
    const earlier = liveStory.find((p) => p.id.startsWith(w1PageId('')) && p.parentId !== null && liveById.has(p.parentId));
    const titled = liveStory.filter((p) => fold(p.title) === fold(NOTES_PARENT_TITLE));
    let parent: Page | null =
      (earlier && earlier.parentId !== null ? liveById.get(earlier.parentId) : undefined) ?? titled.find((p) => p.parentId === null) ?? titled[0] ?? null;
    if (!parent) {
      parent = { ...newPage({ id: makeId(), parentId: null, order: orderAfterLast(storyRoots), now, title: NOTES_PARENT_TITLE, story: true, icon: 'scroll-text' }) };
      parentCreated = parent.id;
      pagesOut.push(parent);
    }
    const parentId = parent.id;
    const siblings = ctx.pages.filter((p) => p.parentId === parentId);
    let order = orderAfterLast(siblings);
    for (const { s, doc } of evenings) {
      // Gespielte Abende: so zählen sie im Fortschritt der Geschichte nicht als offen.
      pagesOut.push({ ...newPage({ id: w1PageId(s.id), parentId, order, now, title: eveningTitle(s), story: true, icon: 'feather' }), content: doc, playState: 'played' });
      order += 1;
    }
  }

  const names = [...unmatched.values()].sort((a, b) => a.localeCompare(b, 'de'));
  return {
    sessions,
    entries,
    pages: pagesOut,
    parentCreated,
    counts: {
      evenings: sessions.length,
      lines: entries.length,
      pages: evenings.length,
      linked,
      skippedEvenings,
      skippedLines,
      skippedPages,
      trashedPages,
    },
    unmatched: names.slice(0, 10),
    unmatchedTotal: names.length,
    numberClashes: [...numberClashes].sort((a, b) => a - b),
    calendar: compareCalendars(backup.calendar, ctx.calendar),
  };
}

/** Ist überhaupt etwas zu übernehmen? */
export const planIsEmpty = (plan: ImportPlan): boolean => plan.sessions.length === 0 && plan.entries.length === 0 && plan.pages.length === 0;

// ── Anwenden und zurücknehmen ──────────────────────────────────────────────

/**
 * Nimmt Abende und Zeilen in die Mitschrift auf. Jede neue Zeile kommt nach Weltzeit an ihren Platz: vor die erste
 * vorhandene Zeile, die später liegt. Vorhandene Zeilen und Abende bleiben unverändert.
 */
export function applyImport(log: SessionLog, plan: Pick<ImportPlan, 'sessions' | 'entries'>): SessionLog {
  const knownSessions = new Set(log.sessions.map((s) => s.id));
  const knownEntries = new Set(log.entries.map((e) => e.id));
  const sessions = plan.sessions.filter((s) => !knownSessions.has(s.id));
  const incoming = plan.entries.filter((e) => !knownEntries.has(e.id));
  if (sessions.length === 0 && incoming.length === 0) return log;
  const merged: LogEntry[] = [];
  let i = 0;
  for (const e of log.entries) {
    while (i < incoming.length && (incoming[i] as LogEntry).time < e.time) merged.push(incoming[i++] as LogEntry);
    merged.push(e);
  }
  while (i < incoming.length) merged.push(incoming[i++] as LogEntry);
  return { ...log, sessions: [...log.sessions, ...sessions], entries: merged };
}

/** Vergleich unabhängig von der Reihenfolge der Felder (nach Speichern und Laden kann sie anders sein). */
function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (isRecord(v))
    return `{${Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`)
      .join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}

/** Übernommene Zeilen, die seither geändert wurden (Text, Art, Stand …): sie bleiben beim Zurücknehmen stehen. */
export function changedImportedEntries(log: SessionLog, plan: Pick<ImportPlan, 'entries'>): string[] {
  const planned = new Map(plan.entries.map((e) => [e.id, stableJson(e)]));
  return log.entries.filter((e) => planned.has(e.id) && planned.get(e.id) !== stableJson(e)).map((e) => e.id);
}

/**
 * Nimmt genau das Übernommene wieder heraus. Was seither in einem übernommenen Abend dazugeschrieben wurde, und
 * übernommene Zeilen, die seither geändert wurden, bleiben – dann ohne Abend.
 */
export function undoImport(log: SessionLog, plan: Pick<ImportPlan, 'sessions' | 'entries'>): SessionLog {
  const sessionIds = new Set(plan.sessions.map((s) => s.id));
  const changed = new Set(changedImportedEntries(log, plan));
  const entryIds = new Set(plan.entries.map((e) => e.id).filter((id) => !changed.has(id)));
  return {
    ...log,
    sessions: log.sessions.filter((s) => !sessionIds.has(s.id)),
    entries: log.entries.filter((e) => !entryIds.has(e.id)).map((e) => (e.sessionId !== null && sessionIds.has(e.sessionId) ? { ...e, sessionId: null } : e)),
    runningId: log.runningId !== null && sessionIds.has(log.runningId) ? null : log.runningId,
    recapHidden: log.recapHidden !== null && sessionIds.has(log.recapHidden) ? null : log.recapHidden,
  };
}

/** Was beim Zurücknehmen mit den angelegten Seiten geschieht. */
export interface PagesUndo {
  /** Unberührt: verschwinden ganz. */
  remove: string[];
  /** Seither geändert (oder darunter liegt Geändertes): gehen als Zweig in den Papierkorb – nur die obersten. */
  trashRoots: string[];
  /** Darunter stehen inzwischen eigene Seiten: bleiben. */
  keep: string[];
}

/**
 * Entscheidet für die angelegten Seiten: unberührte verschwinden, geänderte gehen in den Papierkorb, eine Seite
 * mit eigenen Unterseiten bleibt. Eine Elternseite bleibt mit, solange etwas darunter bleibt, und geht mit in den
 * Papierkorb, wenn etwas darunter dorthin geht – so hängt nie eine Seite an einer verschwundenen.
 */
export function planPagesUndo(planned: readonly Page[], current: readonly Page[]): PagesUndo {
  const byId = new Map(current.map((p) => [p.id, p]));
  const fate = new Map<string, 'remove' | 'trash' | 'keep'>();
  // Erst die Abende, dann die übergeordnete Seite.
  for (const original of [...planned].reverse()) {
    const cur = byId.get(original.id);
    if (!cur || cur.deletedAt !== null) continue;
    const children = current.filter((p) => p.parentId === cur.id && p.deletedAt === null);
    const childFates = children.map((c) => fate.get(c.id) ?? 'keep');
    if (childFates.includes('keep')) fate.set(cur.id, 'keep');
    else if (childFates.includes('trash') || cur.updatedAt !== original.updatedAt) fate.set(cur.id, 'trash');
    else fate.set(cur.id, 'remove');
  }
  const ids = (f: 'remove' | 'trash' | 'keep') => [...fate].filter(([, v]) => v === f).map(([k]) => k);
  const trashRoots = ids('trash').filter((id) => {
    const parentId = byId.get(id)?.parentId ?? null;
    return parentId === null || fate.get(parentId) !== 'trash';
  });
  return { remove: ids('remove'), trashRoots, keep: ids('keep') };
}

/** „12 Abende, 340 Zeilen, 9 Seiten für die Notizen der Abende“ – nur, was vorkommt. */
export function planSummary(counts: Pick<ImportCounts, 'evenings' | 'lines' | 'pages'>): string {
  const parts: string[] = [];
  if (counts.evenings > 0) parts.push(counts.evenings === 1 ? '1 Abend' : `${counts.evenings} Abende`);
  if (counts.lines > 0) parts.push(counts.lines === 1 ? '1 Zeile' : `${counts.lines} Zeilen`);
  if (counts.pages > 0) parts.push(counts.pages === 1 ? '1 Seite für die Notizen eines Abends' : `${counts.pages} Seiten für die Notizen der Abende`);
  return parts.join(', ');
}

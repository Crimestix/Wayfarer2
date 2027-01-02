/**
 * Das Austauschformat `weltwerk-zeitleiste` (docs/zeitleiste.md § 1 und 7): lesen und schreiben. Großzügig beim Lesen –
 * Codeblock-Rahmen, Text drumherum, einzelne Einträge, fehlende Kennungen –, aber genau bei Fehlern: Jeder nennt den
 * Eintrag mit Nummer und Titel. Hier wird nur gelesen; was daraus wird, rechnet domain/timelineImport.
 */
import { monthLength, primaryEra, type CalendarDef } from './calendar';
import { displayTitle } from './pages';
import { normalize } from './search';
import { dateAt, isSafeYear, itemEnd, sortedItems, timeAtDate, type ImportDate, type PageTimeline, type TimelineItem, type TimelinePrecision } from './timelineTab';
import type { Page } from './types';
import { isUnsafePath, zipPath } from './zipRead';

export const TIMELINE_FORMAT = 'weltwerk-zeitleiste';
export const TIMELINE_FORMAT_VERSION = 1;

/** So steht eine Karte ohne eigenen Titel und ohne Seite in der Datei; zurückgelesen ist das kein Titel. */
export const UNTITLED = displayTitle({ title: '' });

export type ImportKind = 'zeitalter' | 'zeitraum' | 'ereignis';
export type ImportAction = 'neu' | 'verknuepfen' | 'aktualisieren';

export interface ImportEntry {
  /** Nummer in der Datei, ab 1. */
  n: number;
  id: string;
  /** null = ohne Angabe (die Zeit zählt). */
  order: number | null;
  title: string;
  kind: ImportKind;
  start: ImportDate;
  end: ImportDate | null;
  place: string;
  /** `id` des Zeitalters oder Zeitraums, unter dessen Seite die neue Seite liegt. */
  parent: string | null;
  action: ImportAction;
  /** Titel der bestehenden Seite. */
  page: string | null;
  fields: [string, string][];
  text: string | null;
  /** Weg zum Bild, vom Ort der JSON aus. */
  banner: string | null;
}

export type ImageKind = 'webp' | 'png' | 'jpg';
/** Ein genanntes Bild im ZIP: seine Art und Prüfsumme – oder warum es nicht geht. */
export type BannerImage = { ok: true; kind: ImageKind; hash: string } | { ok: false; problem: string };

export interface TimelineFile {
  title: string;
  page: string | null;
  tab: string | null;
  calendar: { name: string; era: string; months: string[] } | null;
  entries: ImportEntry[];
  /** Was beim Lesen übergangen oder gedeutet wurde. */
  notes: string[];
  /** Nur Einträge ohne Kopf: Das Ziel ist die offene Zeitleiste. */
  bare: boolean;
  /** Die Bilder zu `banner`; null = ohne ZIP gelesen. */
  images: ReadonlyMap<string, BannerImage> | null;
}

export interface FileProblem {
  /** Nummer des Eintrags ab 1; null = die Datei selbst. */
  n: number | null;
  title: string;
  text: string;
}

export type TimelineRead = { ok: true; file: TimelineFile } | { ok: false; errors: FileProblem[] };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Schreibweise egal: Groß/Klein, Umlaute, Binde- und Unterstriche. */
const keyOf = (k: string): string =>
  k.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');

const folded = (o: Obj): Map<string, unknown> => new Map(Object.entries(o).map(([k, v]) => [keyOf(k), v]));
const first = (m: Map<string, unknown>, ...keys: string[]): unknown => keys.map((k) => m.get(k)).find((v) => v !== undefined);
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');

// ---------------------------------------------------------------- JSON finden

/** Ende des JSON-Werts, der bei `from` beginnt (hinter der letzten Klammer); -1, wenn er nicht schließt. */
function jsonEnd(s: string, from: number): number {
  let depth = 0;
  let quoted = false;
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '\\') i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '{' || c === '[') depth++;
    else if ((c === '}' || c === ']') && --depth === 0) return i + 1;
  }
  return -1;
}

/** Kommas vor einer schließenden Klammer entfernen – außerhalb von Zeichenketten. */
const withoutTrailingCommas = (s: string): string => s.replace(/"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/gs, (m) => (m === ',' ? '' : m));

function tryJson(s: string): { value: unknown } | null {
  for (const candidate of [s, withoutTrailingCommas(s)]) {
    try {
      return { value: JSON.parse(candidate) as unknown };
    } catch {
      // Nächster Versuch.
    }
  }
  return null;
}

function findJson(raw: string): { value: unknown } | { error: string } {
  const s = raw.replace(/^\ufeff/, '').trim();
  if (s === '') return { error: 'Da steht noch nichts.' };
  const whole = tryJson(s);
  if (whole && typeof whole.value === 'object' && whole.value !== null) return whole;
  // Text davor und danach stört nicht – auch nicht, wenn darin Klammern oder kleine Beispiele stehen.
  let broken: string | null = null;
  let other: { value: unknown } | null = null;
  for (let at = s.search(/[{[]/); at >= 0; ) {
    const looks = /^[{[]\s*["{]/.test(s.slice(at, at + 200));
    const end = jsonEnd(s, at);
    const got = end < 0 ? null : tryJson(s.slice(at, end));
    if (got && isTimelineValue(got.value)) return got;
    if (got && isObj(got.value)) other ??= got;
    if (!got && looks) broken = brokenText(s, at);
    if (end < 0 && looks) break;
    const from = end < 0 ? at + 1 : end;
    const next = s.slice(from).search(/[{[]/);
    at = next < 0 ? -1 : from + next;
  }
  if (other && broken === null) return other;
  return { error: broken ?? 'Das ist keine Zeitleiste: Erwartet wird ein Text im Format „weltwerk-zeitleiste“.' };
}

/** Sieht ein Wert nach Zeitleiste, Eintrag oder Liste von Einträgen aus? */
function isTimelineValue(v: unknown): boolean {
  if (Array.isArray(v)) return v.some(isObj);
  if (!isObj(v)) return false;
  const m = folded(v);
  return m.has('eintraege') || m.has('format') || m.has('start');
}

/** Erste Stelle, an der das JSON ab `from` nicht stimmt; die Länge des Texts, wenn er vorher aufhört. */
function jsonErrorAt(s: string, from: number): number {
  const literal = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y;
  const quoted = /"(?:[^"\\\n]|\\.)*"/y;
  const open: string[] = [];
  let i = from;
  const space = () => {
    while (i < s.length && /\s/.test(s[i] as string)) i++;
  };
  const eat = (re: RegExp): boolean => {
    re.lastIndex = i;
    const m = re.exec(s);
    if (m) i += m[0].length;
    return m !== null;
  };
  // `want`: was als Nächstes stehen darf.
  let want: 'value' | 'key' | 'next' = 'value';
  for (;;) {
    space();
    if (i >= s.length) return s.length;
    const c = s[i] as string;
    const close = open[open.length - 1];
    if (want !== 'next' && c === close) want = 'next';
    if (want === 'next') {
      if (c === close) {
        open.pop();
        i++;
        if (open.length === 0) return -1;
      } else if (c === ',') {
        i++;
        want = close === '}' ? 'key' : 'value';
      } else return i;
    } else if (want === 'key') {
      if (!eat(quoted)) return i;
      space();
      if (i >= s.length) return s.length;
      if (s[i] !== ':') return i;
      i++;
      want = 'value';
    } else if (c === '{' || c === '[') {
      open.push(c === '{' ? '}' : ']');
      i++;
      want = c === '{' ? 'key' : 'value';
    } else {
      if (!eat(c === '"' ? quoted : literal)) return i;
      want = 'next';
    }
  }
}

/** Was am Text nicht stimmt, mit Zeile. */
function brokenText(s: string, from: number): string {
  const at = jsonErrorAt(s, from);
  if (at >= s.length) return 'Der Text bricht mittendrin ab – es fehlt das Ende. Kopiere ihn bitte noch einmal ganz.';
  const line = s.slice(0, Math.max(0, at)).split('\n').length;
  return `Der Text ist kein gültiges JSON (Zeile ${line}). Oft ist es ein Anführungszeichen mitten im Text, vor dem ein „\\“ fehlt.`;
}

// ---------------------------------------------------------------- Lesen

const KINDS: Record<string, ImportKind> = { zeitalter: 'zeitalter', aera: 'zeitalter', epoche: 'zeitalter', zeitraum: 'zeitraum', ereignis: 'ereignis', zeitpunkt: 'ereignis' };
const ACTIONS: Record<string, ImportAction> = { neu: 'neu', verknuepfen: 'verknuepfen', verknuepft: 'verknuepfen', aktualisieren: 'aktualisieren' };
const ENTRY_KEYS = new Set(['id', 'reihenfolge', 'titel', 'typ', 'start', 'ende', 'ort', 'uebergeordnet', 'aktion', 'seite', 'felder', 'text', 'banner']);
const HEAD_KEYS = new Set(['format', 'version', 'titel', 'seite', 'reiter', 'kalender', 'eintraege']);

/** Weiter weg rechnet die Zeit in Minuten nicht mehr genau. */
const MAX_YEAR = 10_000_000_000;
const TOO_FAR = 'Das Jahr ist zu groß.';

/** Ganze Zahl, auch als Text und mit echtem Minus. */
function whole(v: unknown): number | null {
  if (typeof v === 'number') return Number.isSafeInteger(v) ? v : null;
  if (typeof v !== 'string') return null;
  const t = v.trim().replace(/\u2212/g, '-');
  return /^-?\d+$/.test(t) ? Number(t) : null;
}

function readDate(v: unknown, what: string): ImportDate | string {
  if (!isObj(v)) {
    const year = whole(v);
    if (year === null) return `${what} hat kein lesbares Jahr.`;
    return Math.abs(year) > MAX_YEAR ? `${what}: ${TOO_FAR}` : { year, month: null, day: null };
  }
  const m = folded(v);
  const year = whole(first(m, 'jahr', 'year'));
  if (year === null) return `${what} hat kein lesbares Jahr.`;
  if (Math.abs(year) > MAX_YEAR) return `${what}: ${TOO_FAR}`;
  const part = (keys: string[], name: string): number | null | string => {
    const raw = first(m, ...keys);
    if (raw === undefined || raw === null || raw === '') return null;
    const n = whole(raw);
    return n === null || n < 1 ? `${what}: ${name} „${String(raw)}“ gibt es nicht.` : n;
  };
  const month = part(['monat', 'month'], 'Den Monat');
  const day = part(['tag', 'day'], 'Den Tag');
  if (typeof month === 'string') return month;
  if (typeof day === 'string') return day;
  return { year, month, day: month === null ? null : day };
}

const scalar = (v: unknown): string =>
  Array.isArray(v) ? v.map(scalar).filter((x) => x !== '').join(', ') : typeof v === 'boolean' ? (v ? 'ja' : 'nein') : text(v).replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1');

/** Felder als Objekt oder Liste. Gleichnamige werden zu einem Wert – die Seite hat je Name nur eine Zeile; `joined` nennt sie. */
function readFields(v: unknown, joined: (name: string) => void): [string, string][] {
  const pairs: [string, unknown][] = isObj(v)
    ? Object.entries(v)
    : Array.isArray(v)
      ? v.filter(isObj).map((o): [string, unknown] => {
          const m = folded(o);
          return [text(first(m, 'name', 'feld')), first(m, 'wert', 'value')];
        })
      : [];
  const out = new Map<string, { name: string; values: string[] }>();
  for (const [name, raw] of pairs) {
    const value = scalar(raw);
    if (name.trim() === '' || value === '') continue;
    const key = normalize(name.trim().replace(/\s+/g, ' '));
    const there = out.get(key);
    if (!there) out.set(key, { name: name.trim(), values: [value] });
    else if (!there.values.includes(value)) {
      there.values.push(value);
      joined(there.name);
    }
  }
  return [...out.values()].map(({ name, values }) => [name, values.join(', ')]);
}

/** Liegt das Ende vor dem Beginn? Ohne Monat oder Tag zählt das ganze Jahr bzw. der ganze Monat. */
const endsBefore = (a: ImportDate, b: ImportDate): boolean => {
  const y = b.year - a.year;
  if (y !== 0 || a.month === null || b.month === null) return y < 0;
  const m = b.month - a.month;
  return m !== 0 || a.day === null || b.day === null ? m < 0 : b.day < a.day;
};

const slug = (s: string): string => normalize(s).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');

/** Liest eine Zeitleiste aus eingefügtem Text oder einer Datei; bei Fehlern alle auf einmal, je mit Eintrag. */
export function readTimelineFile(raw: string): TimelineRead {
  const fail = (t: string): TimelineRead => ({ ok: false, errors: [{ n: null, title: '', text: t }] });
  const found = findJson(raw);
  if ('error' in found) return fail(found.error);
  const notes: string[] = [];
  let head = new Map<string, unknown>();
  let list: unknown[];
  let bare = false;
  if (Array.isArray(found.value)) {
    list = found.value;
    bare = true;
  } else {
    const obj = folded(found.value as Obj);
    if (obj.has('eintraege') || obj.has('format') || obj.has('version')) {
      if (obj.get('format') !== TIMELINE_FORMAT) return fail(`Das Format ist „${text(obj.get('format')) || 'nicht angegeben'}“ – Weltwerk liest „${TIMELINE_FORMAT}“.`);
      if (whole(obj.get('version')) !== TIMELINE_FORMAT_VERSION) return fail(`Die Version ist „${text(obj.get('version')) || 'nicht angegeben'}“ – Weltwerk liest Version ${TIMELINE_FORMAT_VERSION}.`);
      const entries = obj.get('eintraege');
      if (!Array.isArray(entries)) return fail('In der Datei fehlt die Liste „eintraege“.');
      head = obj;
      list = entries;
      const unknown = [...obj.keys()].filter((k) => !HEAD_KEYS.has(k));
      if (unknown.length) notes.push(`Im Kopf übergangen: ${unknown.join(', ')}`);
    } else if (obj.has('start') && (obj.has('titel') || obj.has('seite'))) {
      list = [found.value];
      bare = true;
    } else return fail(`Das ist keine Zeitleiste: Erwartet wird ein Text im Format „${TIMELINE_FORMAT}“.`);
  }
  if (list.length === 0) return fail('Die Liste der Einträge ist leer.');

  const errors: FileProblem[] = [];
  const entries: ImportEntry[] = [];
  const skipped = new Map<string, number>();
  const joined = new Set<string>();
  const ids = new Map<string, number>();
  const made = new Set<number>();
  list.forEach((rawEntry, i) => {
    const n = i + 1;
    if (!isObj(rawEntry)) {
      errors.push({ n, title: '', text: 'Das ist kein Eintrag.' });
      return;
    }
    const m = folded(rawEntry);
    for (const k of Object.keys(rawEntry)) if (!ENTRY_KEYS.has(keyOf(k))) skipped.set(k, (skipped.get(k) ?? 0) + 1);
    const page = text(m.get('seite')) || null;
    const title = text(m.get('titel')) || page || '';
    const problem = (t: string) => errors.push({ n, title, text: t });
    if (title === '') problem('Der Titel fehlt.');
    const start = m.get('start') === undefined || m.get('start') === null ? 'Der Beginn fehlt.' : readDate(m.get('start'), 'Der Beginn');
    const rawEnd = m.get('ende');
    const end = rawEnd === undefined || rawEnd === null || rawEnd === '' ? null : readDate(rawEnd, 'Das Ende');
    if (typeof start === 'string') problem(start);
    if (typeof end === 'string') problem(end);
    if (typeof start !== 'string' && end !== null && typeof end !== 'string' && endsBefore(start, end)) problem('Das Ende liegt vor dem Beginn.');
    const rawKind = text(m.get('typ'));
    const kind = rawKind === '' ? (end === null ? 'ereignis' : 'zeitraum') : KINDS[keyOf(rawKind)];
    if (!kind) problem(`Den Typ „${rawKind}“ gibt es nicht (zeitalter, zeitraum oder ereignis).`);
    const rawAction = text(m.get('aktion'));
    const action = rawAction === '' ? 'neu' : ACTIONS[keyOf(rawAction)];
    if (!action) problem(`Die Aktion „${rawAction}“ gibt es nicht (neu, verknuepfen oder aktualisieren).`);
    const rawOrder = m.get('reihenfolge');
    const order = typeof rawOrder === 'number' && Number.isFinite(rawOrder) ? rawOrder : whole(rawOrder);
    if (rawOrder !== undefined && rawOrder !== null && order === null) problem('Die Reihenfolge ist keine Zahl.');
    const rawBanner = text(m.get('banner'));
    if (rawBanner !== '' && isUnsafePath(rawBanner)) problem(`Das Banner „${rawBanner}“ führt aus dem ZIP hinaus. Erlaubt ist nur ein Pfad darin, etwa „Banner/bild.webp“.`);
    let id = text(m.get('id'));
    if (id !== '') {
      const twin = ids.get(id);
      if (twin !== undefined) problem(`Die Kennung „${id}“ trägt schon Eintrag ${twin}.`);
    } else made.add(n);
    if (id !== '' && !ids.has(id)) ids.set(id, n);
    if (typeof start === 'string' || typeof end === 'string' || !kind || !action) return;
    entries.push({
      n, id, title, kind, start, end, action, page,
      // Fehlt die Reihenfolge, zählt die Stelle in der Liste; ein einzelner Eintrag ordnet sich nach seiner Zeit ein.
      order: rawOrder === undefined ? (bare && list.length === 1 ? null : n) : order,
      place: text(m.get('ort')),
      parent: text(m.get('uebergeordnet')) || null,
      fields: readFields(m.get('felder'), (name) => joined.add(name)),
      text: typeof m.get('text') === 'string' && (m.get('text') as string).trim() !== '' ? (m.get('text') as string) : null,
      banner: rawBanner === '' ? null : zipPath(rawBanner),
    });
  });
  // Fehlende Kennungen erst, wenn alle gegebenen bekannt sind – so bleibt jede eindeutig und beim nächsten Mal dieselbe.
  for (const e of entries) {
    if (!made.has(e.n)) continue;
    const base = `${slug(e.title) || 'eintrag'}-${e.start.year}`;
    let id = base;
    for (let k = 2; ids.has(id); k++) id = `${base}-${k}`;
    ids.set(id, e.n);
    e.id = id;
  }
  // „uebergeordnet“ im Kreis ergäbe Seiten, die in sich selbst liegen.
  const byId = new Map(entries.map((e) => [e.id, e]));
  for (const e of entries) {
    const seen = new Set<string>();
    let at: ImportEntry | undefined = e;
    while (at && !seen.has(at.id)) {
      seen.add(at.id);
      at = at.parent === null ? undefined : byId.get(at.parent);
    }
    if (at?.id === e.id) errors.push({ n: e.n, title: e.title, text: '„uebergeordnet“ führt im Kreis zu diesem Eintrag zurück.' });
  }
  if (errors.length) return { ok: false, errors: errors.sort((a, b) => (a.n ?? 0) - (b.n ?? 0)) };
  for (const [k, count] of skipped) notes.push(`Übergangen: „${k}“ (${count === 1 ? '1 Eintrag' : `${count} Einträge`})`);

  if (joined.size) notes.push(`Mehrfach angegebene Felder stehen zusammen in einer Zeile: ${[...joined].map((f) => `„${f}“`).join(', ')}`);

  const rawCal = head.get('kalender');
  const cal = isObj(rawCal) ? folded(rawCal) : null;
  const months = cal ? first(cal, 'monate', 'monatsnamen', 'months') : undefined;
  return {
    ok: true,
    file: {
      title: text(head.get('titel')),
      page: text(head.get('seite')) || null,
      tab: text(head.get('reiter')) || null,
      calendar: cal
        ? {
            name: text(first(cal, 'name', 'kalendername', 'kalender')),
            era: text(first(cal, 'aera', 'era', 'zeitrechnung')),
            months: Array.isArray(months) ? months.map((x) => (isObj(x) ? text(folded(x).get('name')) : text(x))).filter((x) => x !== '') : [],
          }
        : null,
      entries,
      notes,
      bare,
      images: null,
    },
  };
}

/** Könnte das eine Zeitleiste sein? Für Strg+V auf der offenen Zeitleiste – schnell, ohne alles zu prüfen. */
export function looksLikeTimeline(raw: string): boolean {
  return /[{[]/.test(raw) && (raw.includes(TIMELINE_FORMAT) || (/"start"\s*:/i.test(raw) && /"(?:titel|seite)"\s*:/i.test(raw)));
}

// ---------------------------------------------------------------- Datum ↔ Karte

const COARSE: Record<TimelinePrecision, number> = { year: 0, month: 1, day: 2, time: 2 };
const levelOf = (d: ImportDate): number => (d.month === null ? 0 : d.day === null ? 1 : 2);
const cut = (d: ImportDate, level: number): ImportDate => ({ year: d.year, month: level > 0 ? d.month : null, day: level > 1 ? d.day : null });
export const sameDate = (a: ImportDate | null, b: ImportDate | null): boolean => a === b || (a !== null && b !== null && a.year === b.year && a.month === b.month && a.day === b.day);

/** Beginn und Ende so, wie eine Karte sie zeigt: in der gröberen Genauigkeit beider Seiten; gleich = ein Zeitpunkt. */
export function shownDates(start: ImportDate, end: ImportDate | null): { start: ImportDate; end: ImportDate | null } {
  const level = Math.min(levelOf(start), end === null ? 2 : levelOf(end));
  const a = cut(start, level);
  const b = end === null ? null : cut(end, level);
  return { start: a, end: sameDate(a, b) ? null : b };
}

/** Datum einer Karte in der Schreibweise der Datei. */
export function itemDates(cal: CalendarDef, i: Pick<TimelineItem, 'start' | 'end' | 'precision'>): { start: ImportDate; end: ImportDate | null } {
  const offset = primaryEra(cal).offset;
  const of = (time: number): ImportDate => {
    const d = dateAt(cal, time);
    return cut({ year: d.year - offset, month: d.month + 1, day: d.day }, COARSE[i.precision]);
  };
  const start = of(i.start);
  const end = i.end === null ? null : of(itemEnd(i));
  return { start, end: sameDate(start, end) ? null : end };
}

/** Zeit und Genauigkeit einer Karte aus den Daten der Datei; ein Text, wenn es das Datum im Kalender nicht gibt. */
export function cardTimes(cal: CalendarDef, start: ImportDate, end: ImportDate | null): { start: number; end: number | null; precision: TimelinePrecision } | string {
  const offset = primaryEra(cal).offset;
  const at = (d: ImportDate, what: string): number | string => {
    const year = d.year + offset;
    if (d.month !== null && d.month > cal.months.length) return `${what}: Der Kalender hat keinen ${d.month}. Monat.`;
    const month = (d.month ?? 1) - 1;
    if (!isSafeYear(cal, year)) return `${what}: ${TOO_FAR}`;
    const time = timeAtDate(cal, { year, month, day: d.day ?? 1 });
    return time ?? `${what}: ${cal.months[month]?.name ?? 'Der Monat'} hat nur ${monthLength(cal, year, month)} Tage.`;
  };
  const shown = shownDates(start, end);
  const a = at(start, 'Der Beginn');
  if (typeof a === 'string') return a;
  const b = end === null || shown.end === null ? null : at(end, 'Das Ende');
  if (typeof b === 'string') return b;
  const level = Math.min(levelOf(start), end === null ? 2 : levelOf(end));
  return { start: a, end: b, precision: level === 0 ? 'year' : level === 1 ? 'month' : 'day' };
}

// ---------------------------------------------------------------- Für Claude kopieren

const fileDate = (d: ImportDate | null) => (d === null ? null : { jahr: d.year, monat: d.month, tag: d.day });

/** Die Zeitleiste im Austauschformat. Kennung ist die gespeicherte, sonst die der Karte – an den Karten ändert sich nichts. */
export function timelineToFile(input: { page: Page; tabId: string; timeline: PageTimeline; cal: CalendarDef; get: (id: string) => Page | undefined }): string {
  const { page, timeline, cal } = input;
  const items = sortedItems(timeline.items, cal);
  const idByPage = new Map<string, string>();
  for (const i of items) if (i.pageId !== null && i.end !== null && !idByPage.has(i.pageId)) idByPage.set(i.pageId, i.importId ?? i.id);
  const entries = items.map((i) => {
    const linked = i.pageId === null ? undefined : input.get(i.pageId);
    const alive = linked && linked.deletedAt === null ? linked : undefined;
    const now = itemDates(cal, i);
    // Unverändert seit dem Import: so genau, wie es in der Datei stand.
    const was = i.imported ? shownDates(i.imported.start, i.imported.end) : null;
    const exact = i.imported && was && sameDate(was.start, now.start) && sameDate(was.end, now.end) ? i.imported : now;
    const parent = alive?.parentId ? idByPage.get(alive.parentId) : undefined;
    return {
      id: i.importId ?? i.id,
      reihenfolge: i.order ?? null,
      titel: i.title.trim() || linked?.title.trim() || UNTITLED,
      typ: i.era ? 'zeitalter' : exact.end === null ? 'ereignis' : 'zeitraum',
      start: fileDate(exact.start),
      ende: fileDate(exact.end),
      ort: i.place ?? null,
      uebergeordnet: parent ?? null,
      aktion: 'verknuepfen',
      seite: alive ? alive.title.trim() || null : null,
      felder: null,
      text: null,
    };
  });
  const tab = page.tabs.find((t) => t.id === input.tabId);
  const head = {
    format: TIMELINE_FORMAT,
    version: TIMELINE_FORMAT_VERSION,
    titel: tab?.name || page.title,
    seite: page.title,
    reiter: tab?.name ?? null,
    kalender: { name: cal.name, aera: primaryEra(cal).label, monate: cal.months.map((m) => m.name) },
  };
  // Ein Eintrag je Zeile: lesbar und deutlich kürzer als voll eingerückt.
  return `${JSON.stringify(head, null, 2).slice(0, -2)},\n  "eintraege": [\n${entries.map((e) => `    ${JSON.stringify(e)}`).join(',\n')}\n  ]\n}`;
}

/** „Für Claude kopieren“: kurze Anleitung und die Zeitleiste im selben Format. */
export function timelineForClaude(input: Parameters<typeof timelineToFile>[0]): string {
  const months = input.cal.months.map((m, i) => `${i + 1} ${m.name}`).join(', ');
  return `Das ist meine Zeitleiste aus Weltwerk. Antworte mit genau einem JSON-Codeblock im selben Format; ich füge ihn in Weltwerk ein.

Regeln:
- Gib nur Einträge zurück, die neu sind oder sich ändern. Was fehlt, bleibt in Weltwerk stehen. Der Kopf (format, version, seite, reiter) bleibt, wie er ist.
- id: bei vorhandenen Einträgen nie ändern; neue bekommen eine eigene, sprechende und eindeutige Kennung.
- typ: zeitalter, zeitraum oder ereignis. start und ende: {"jahr", "monat", "tag"}; Jahre vor 0 negativ; monat und tag dürfen null sein; ende ist bei Ereignissen null.
- Monate: ${months}.
- reihenfolge: Zahl, sortiert nur innerhalb desselben Jahres.
- uebergeordnet: id des Zeitalters oder Zeitraums, unter dem eine neue Seite liegen soll, sonst null. ort: Schauplatz oder null.
- aktion: "neu" legt Karte und Seite an. "verknuepfen" legt nur die Karte an und verbindet sie mit der bestehenden Seite, deren Titel in seite steht. "aktualisieren" benennt die bestehende Seite seite in titel um und ersetzt ihren Text.
- felder: Name und Wert für die Kopfdaten der Seite oder null. text: Seiteninhalt als Markdown, Verweise als [[Seitentitel]], oder null. null und Leeres löschen nie etwas.

\`\`\`json
${timelineToFile(input)}
\`\`\`
`;
}

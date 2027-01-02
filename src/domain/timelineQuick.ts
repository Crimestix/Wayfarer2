/**
 * Schnell eintragen (docs/zeitleiste.md § 6): eine Zeile „Jahr Titel“ lesen, und was sonst schon eine Zeit hat – Seiten
 * mit Datum in ihren Feldern, Ereignisse des Kalenders – als Karten ableiten, ohne etwas zu kopieren.
 */
import { MINUTES_PER_DAY, primaryEra, type CalendarDef } from './calendar';
import type { WorldEvent } from './events';
import { displayTitle, pageDocs } from './pages';
import { normalize } from './search';
import { addItem, cleanItem, dateAt, newItem, type PageTimeline, type TimelineItem, type TimelinePrecision } from './timelineTab';
import { parseHistoryDate } from './timelineViews';
import type { DocNode, FieldRow, Page } from './types';

export interface When {
  start: number;
  end: number | null;
  precision: TimelinePrecision;
}

const key = (s: string): string => normalize(s.trim().replace(/\s+/g, ' '));
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const RANK: Record<TimelinePrecision, number> = { year: 0, month: 1, day: 2, time: 3 };

// ---------------------------------------------------------------- Datum am Anfang einer Zeile

/** Muster je Kalender: bauen kostet, und bei tausenden Seiten wird oft gelesen. */
const patterns = new WeakMap<CalendarDef, { date: RegExp; era: string }>();
function patternOf(cal: CalendarDef): { date: RegExp; era: string } {
  const hit = patterns.get(cal);
  if (hit) return hit;
  const names = cal.months.map((m) => m.name.trim()).filter((n) => n !== '').sort((a, b) => b.length - a.length);
  const month = names.length ? `(?:${names.map((n) => escapeRe(n).replace(/\s+/g, '\\s+')).join('|')})` : '(?!)';
  const label = primaryEra(cal).label.trim();
  const era = label ? `(?:\\s*${escapeRe(label)}(?![\\p{L}\\p{N}]))?` : '';
  const year = `-?(?:\\d{1,3}(?:\\.\\d{3})+|\\d+)(?![\\d.:]*\\d)`;
  const date = new RegExp(
    `^(?:(?:um|ca\\.?|etwa|circa|ab|seit|im|am|in|anno|von|vom)\\s+)*(?:(\\d{1,3}\\.\\s*\\d{1,2}\\.\\s*-?\\d+)|((?:\\d{1,3}\\.?\\s+)?${month}(?:\\s+im\\s+Jahr)?\\s+${year})|(?:(?:im\\s+)?Jahre?\\s+)?(${year}))${era}(?![\\p{L}\\p{N}])`,
    'iu',
  );
  const out = { date, era };
  patterns.set(cal, out);
  return out;
}

/** Nur Tag oder Tag und Monat vor „bis“: „3. bis 5. Laub 12“, „3. Saat bis 5. Laub 12“. */
function shortStart(cal: CalendarDef, text: string): { head: string; rest: string } | null {
  const m = /^(?:vom\s+|von\s+)?(\d{1,3}\.(?:\s+[^\d\s–—-][^\d–—]*?)?)\s*(?:bis(?:\s+zum)?|[–—-])\s*(?=\d{1,3}\.)/iu.exec(text);
  if (!m) return null;
  const head = (m[1] as string).trim();
  const name = head.replace(/^\d+\.\s*/, '');
  if (name !== '' && !cal.months.some((x) => key(x.name) === key(name))) return null;
  return { head, rest: text.slice(m[0].length) };
}

interface Lead {
  when: When;
  rest: string;
}

/** Liest ein Datum oder einen Zeitraum am Anfang; `rest` ist, was dahinter steht. Text = was daran nicht stimmt. */
function leadingWhen(cal: CalendarDef, input: string, now: number | null): Lead | string | null {
  const text = input.trim().replace(/\s+/g, ' ').replace(/\u2212/g, '-').replace(/^[–—](?=\d)/, '-');
  const { date } = patternOf(cal);
  const take = (s: string): { time: number; precision: TimelinePrecision; raw: string; rest: string } | string | null => {
    const m = date.exec(s);
    if (!m) return null;
    const raw = (m[1] ?? m[2] ?? m[3] ?? '').trim();
    const d = parseHistoryDate(cal, raw);
    return d ? { time: d.time, precision: d.precision, raw, rest: s.slice(m[0].length) } : `Das Datum „${raw}“ gibt es nicht.`;
  };
  const range = (a: { time: number; precision: TimelinePrecision }, b: { time: number; precision: TimelinePrecision }, rest: string): Lead | string => {
    if (b.time < a.time) return 'Das Ende liegt vor dem Beginn.';
    const precision = RANK[a.precision] <= RANK[b.precision] ? a.precision : b.precision;
    return { when: { start: a.time, end: b.time > a.time ? b.time : null, precision }, rest };
  };
  const short = shortStart(cal, text);
  if (short) {
    const b = take(short.rest);
    if (b !== null && typeof b !== 'string' && b.precision === 'day') {
      const d = dateAt(cal, b.time);
      const year = d.year - primaryEra(cal).offset;
      const a = parseHistoryDate(cal, `${/^\d+\.$/.test(short.head) ? `${short.head} ${cal.months[d.month]?.name ?? ''}` : short.head} ${year}`);
      if (a) return range(a, b, b.rest);
    }
  }
  const a = take(text);
  if (a === null || typeof a === 'string') return a;
  const sep = /^\s*(?:bis(?:\s+(?:zum|ins))?(?=\s)|[–—-]|→|->)\s*/iu.exec(a.rest);
  if (sep) {
    const tail = a.rest.slice(sep[0].length).replace(/^[–—](?=\d)/, '-');
    const today = /^(?:heute|jetzt)(?![\p{L}\p{N}])/iu.exec(tail);
    if (today && now !== null) return range(a, { time: Math.max(a.time, now), precision: a.precision }, tail.slice(today[0].length));
    const b = take(tail);
    if (typeof b === 'string') return b;
    // „1204 - 3 Türme brennen“: ein Ende vor dem Beginn hinter einem Strich gehört zum Titel.
    if (b !== null && !(b.time < a.time && !/bis/i.test(sep[0]) && b.rest.trim() !== '' && !b.raw.startsWith('-'))) return range(a, b, b.rest);
  }
  return { when: { start: a.time, end: null, precision: a.precision }, rest: a.rest };
}

/** Ein ganzer Wert als Datum oder Zeitraum („−340 bis −200 NZ“, „um 1204“, „3. Saat 12 (Abend)“); null, wenn es keins ist. */
export function parseWhen(cal: CalendarDef, value: string, now: number | null = null): When | null {
  const lead = leadingWhen(cal, value, now);
  if (lead === null || typeof lead === 'string') return null;
  return /^\s*(?:\([^)]*\))?\s*[.,;]?\s*$/.test(lead.rest) ? lead.when : null;
}

// ---------------------------------------------------------------- Zeile lesen

export interface QuickLine {
  /** Die Zeile, wie sie dasteht. */
  text: string;
  title: string;
  when: When | null;
  /** Das Datum stammt von der Seite, nicht aus der Zeile. */
  fromPage: boolean;
  /** Seiten, die genau so heißen (auch Zweitnamen): eine = wird verbunden, mehrere = nachfragen. */
  pages: Page[];
  /** Was fehlt oder nicht stimmt; null = kann eingetragen werden. */
  problem: string | null;
}

interface PageNames {
  titles: Map<string, Page[]>;
  aliases: Map<string, Page[]>;
  list: { page: Page; names: string[] }[];
}

/** Namen aller Seiten, einmal je Stand – hundert eingefügte Zeilen suchen sonst hundertmal durch alle Seiten. */
const nameCache = new WeakMap<readonly Page[], PageNames>();
function namesOf(pages: readonly Page[]): PageNames {
  const hit = nameCache.get(pages);
  if (hit) return hit;
  const out: PageNames = { titles: new Map(), aliases: new Map(), list: [] };
  const put = (m: Map<string, Page[]>, k: string, p: Page): void => {
    const known = m.get(k);
    if (!known) m.set(k, [p]);
    else if (!known.includes(p)) known.push(p);
  };
  for (const p of pages) {
    if (p.deletedAt !== null || p.isTemplate) continue;
    const title = key(p.title);
    const aliases = p.aliases.map(key);
    put(out.titles, title, p);
    for (const a of aliases) put(out.aliases, a, p);
    out.list.push({ page: p, names: [title, ...aliases] });
  }
  nameCache.set(pages, out);
  return out;
}

function named(pages: readonly Page[], title: string): Page[] {
  const k = key(title);
  if (k === '') return [];
  const names = namesOf(pages);
  return [...(names.titles.get(k) ?? names.aliases.get(k) ?? [])];
}

/** Seiten, die zum getippten Titel passen: gleicher Name, dann Anfang, Wortanfang, Mitte; Regelwerk und Ähnliches zuletzt. */
export function suggestPages(pages: readonly Page[], title: string, limit = 6): Page[] {
  const q = key(title);
  if (q.length < 2) return [];
  const score = (n: string): number => (n === q ? 0 : n.startsWith(q) ? 1 : n.includes(` ${q}`) ? 2 : n.includes(q) ? 3 : 9);
  return namesOf(pages)
    .list.map(({ page, names }) => ({ page, score: Math.min(...names.map(score)) * 2 + (page.area || page.origin ? 1 : 0) }))
    .filter((h) => h.score < 18)
    .sort((a, b) => a.score - b.score || a.page.title.length - b.page.title.length || a.page.title.localeCompare(b.page.title, 'de'))
    .slice(0, limit)
    .map((h) => h.page);
}

/** Liest eine Zeile „Jahr Titel“. Heißt eine Seite genau wie die ganze Zeile, ist sie gemeint. */
export function readQuickLine(cal: CalendarDef, text: string, pages: readonly Page[], now: number | null = null): QuickLine {
  const line = text.trim().replace(/^[-*•]\s+(?=\S)/, '').replace(/^\[\[(.+)\]\]$/, '$1');
  const byPage = (title: string, hits: Page[]): QuickLine => {
    const when = hits.length === 1 ? (pageWhen(cal, hits[0] as Page, now)?.when ?? null) : null;
    const problem = when ? null : hits.length > 1 ? `„${title}“ gibt es ${hits.length}-mal.` : 'Das Jahr fehlt, z. B. „1204 Titel“.';
    return { text, title, when, fromPage: when !== null, pages: hits, problem };
  };
  const whole = named(pages, line);
  if (whole.length) return byPage(line, whole);
  const lead = leadingWhen(cal, line, now);
  if (typeof lead === 'string') return { text, title: line, when: null, fromPage: false, pages: [], problem: lead };
  if (lead === null) return byPage(line, []);
  const title = lead.rest.replace(/^\s*[:,;–—|-]+\s*|^\s+/, '').replace(/^\[\[(.+)\]\]$/, '$1').trim();
  return { text, title, when: lead.when, fromPage: false, pages: named(pages, title), problem: title === '' ? 'Der Titel fehlt.' : null };
}

/** Mehrere Zeilen auf einmal; leere fallen weg. */
export function readQuickLines(cal: CalendarDef, text: string, pages: readonly Page[], now: number | null = null): QuickLine[] {
  return text.split(/\r\n?|\n/).filter((l) => l.trim() !== '').map((l) => readQuickLine(cal, l, pages, now));
}

/** Trägt eine gelesene Zeile ein; ohne Datum bleibt die Zeitleiste, wie sie ist. `pageId`: die gewählte Seite. */
export function addQuickLine(t: PageTimeline, id: string, line: QuickLine, opts: { pageId?: string | null; laneId?: string | null } = {}): PageTimeline {
  if (!line.when) return t;
  const pageId = opts.pageId !== undefined ? opts.pageId : line.pages.length === 1 ? (line.pages[0] as Page).id : null;
  return addItem(t, newItem(id, line.when.start, { title: line.title, end: line.when.end, precision: line.when.precision, pageId, laneId: opts.laneId ?? null }));
}

/** Die Zeile mit einer gewählten Seite (null = ausdrücklich ohne Seite): ihr Titel, und ohne Jahr das Datum der Seite. */
export function withPage(cal: CalendarDef, line: QuickLine, page: Page | null, now: number | null = null): QuickLine {
  const own = line.fromPage ? null : line.when;
  if (!page) return { ...line, when: own, fromPage: false, pages: [], problem: own ? (line.title === '' ? 'Der Titel fehlt.' : null) : 'Das Jahr fehlt, z. B. „1204 Titel“.' };
  const when = own ?? pageWhen(cal, page, now)?.when ?? null;
  return { ...line, title: displayTitle(page), when, fromPage: own === null && when !== null, pages: [page], problem: when ? null : 'Das Jahr fehlt, z. B. „1204 Titel“.' };
}

/** Der Text der Zeile mit einem anderen Titel; das Datum davor bleibt, wie es getippt ist. */
export function replaceTitle(line: QuickLine, title: string): string {
  const text = line.text.replace(/\s+/g, ' ').trimStart();
  const at = line.title === '' ? -1 : text.lastIndexOf(line.title);
  return at < 0 ? `${text.trimEnd()} ${title}`.trim() : text.slice(0, at) + title;
}

/** Eine Karte, die dieselbe Seite oder denselben Titel zur selben Zeit schon zeigt. */
export function sameCard(t: PageTimeline, line: QuickLine): TimelineItem | undefined {
  const pageId = line.pages.length === 1 ? (line.pages[0] as Page).id : null;
  const k = key(line.title);
  return t.items.find((i) => (pageId !== null && i.pageId === pageId) || (line.when !== null && i.start === line.when.start && k !== '' && key(i.title) === k));
}

// ---------------------------------------------------------------- Seiten mit Datum

/** Feldnamen, die eine Zeit nennen – der Reihe nach. Ein Paar (Beginn, Ende) ergibt einen Zeitraum. */
const WHOLE_FIELDS = ['zeitraum', 'datum', 'jahr', 'zeitpunkt', 'regierungszeit', 'lebenszeit'];
const LATE_FIELDS = ['erbaut', 'errichtet', 'entstanden', 'zerstort', 'gefallen'];
const PAIRS: readonly (readonly [readonly string[], readonly string[]])[] = [
  [['beginn', 'begann', 'start', 'anfang', 'von'], ['ende', 'endete', 'bis']],
  [['gegrundet', 'grundung', 'gegrundet im jahr', 'grundungsjahr'], ['aufgelost', 'untergang', 'untergegangen', 'zerstort', 'gefallen']],
  [['geboren', 'geburt', 'geburtsjahr', 'geburtsdatum', 'geburtstag'], ['gestorben', 'tod', 'todesjahr', 'todesdatum', 'verstorben']],
];

function inlineRows(doc: DocNode, out: FieldRow[]): void {
  if (doc.type === 'wwBlock') {
    const data = doc.attrs?.['data'] as { kind?: unknown; rows?: unknown } | undefined;
    if (data?.kind === 'fields' && Array.isArray(data.rows)) out.push(...(data.rows as FieldRow[]).filter((r) => typeof r?.name === 'string' && typeof r.value === 'string'));
  }
  for (const n of doc.content ?? []) inlineRows(n, out);
}

export interface PageWhen {
  when: When;
  /** Name des Felds (oder der beiden), aus dem das Datum stammt. */
  field: string;
}

const whenCache = new WeakMap<Page, { cal: CalendarDef; now: number | null; hit: PageWhen | null }>();

/** Datum einer Seite aus ihren Feldern (Seitenleiste zuerst, dann Felder im Text); null, wenn sie keins nennt. */
export function pageWhen(cal: CalendarDef, page: Page, now: number | null = null): PageWhen | null {
  const known = whenCache.get(page);
  if (known && known.cal === cal && known.now === now) return known.hit;
  const rows = page.blocks.flatMap((b) => (b.kind === 'fields' ? b.rows : []));
  for (const d of pageDocs(page)) inlineRows(d, rows);
  const byName = new Map<string, FieldRow>();
  for (const r of rows) {
    const k = key(r.name.replace(/:\s*$/, ''));
    if (r.value.trim() !== '' && !byName.has(k)) byName.set(k, r);
  }
  const read = (names: readonly string[]): { when: When; name: string } | null => {
    for (const n of names) {
      const r = byName.get(n);
      const when = r ? parseWhen(cal, r.value, now) : null;
      if (r && when) return { when, name: r.name.trim() };
    }
    return null;
  };
  let hit: PageWhen | null = null;
  const single = byName.size ? read(WHOLE_FIELDS) : null;
  if (single) hit = { when: single.when, field: single.name };
  for (const [from, to] of byName.size && !hit ? PAIRS : []) {
    const a = read(from);
    const b = read(to);
    if (a && b && b.when.start > a.when.start) {
      const precision = RANK[a.when.precision] <= RANK[b.when.precision] ? a.when.precision : b.when.precision;
      hit = { when: { start: a.when.start, end: b.when.end ?? b.when.start, precision }, field: `${a.name} – ${b.name}` };
    } else if (a) hit = { when: a.when, field: a.name };
    else if (b) hit = { when: b.when, field: b.name };
    if (hit) break;
  }
  if (!hit && byName.size) {
    const late = read(LATE_FIELDS);
    if (late) hit = { when: late.when, field: late.name };
  }
  whenCache.set(page, { cal, now, hit });
  return hit;
}

// ---------------------------------------------------------------- Abgeleitete Karten

export const isDerivedId = (id: string): boolean => /^(?:seite|kalender):/.test(id);

/** „37 Seiten und 2 Ereignisse des Kalenders haben ein Datum“ – das ruhige Angebot; leer, wenn es nichts gibt. */
export function derivedOffer(derived: readonly DerivedItem[]): string {
  const pages = derived.filter((d) => d.from.kind === 'page').length;
  const events = derived.length - pages;
  const parts = [
    ...(pages ? [pages === 1 ? '1 Seite' : `${pages} Seiten`] : []),
    ...(events ? [events === 1 ? '1 Ereignis des Kalenders' : `${events} Ereignisse des Kalenders`] : []),
  ];
  return parts.length === 0 ? '' : `${parts.join(' und ')} ${derived.length === 1 ? 'hat' : 'haben'} ein Datum`;
}

/** Woher eine abgeleitete Karte stammt, in einem Satz. */
export const derivedSource = (d: DerivedItem): string =>
  d.from.kind === 'page' ? `Aus dem Feld „${d.from.field.replace(/:\s*$/, '')}“ der Seite` : d.from.repeats ? 'Aus dem Kalender, wiederholt sich' : 'Aus dem Kalender';

/** Alle Zeitleisten der Welt, für „In die Zeitleiste …“. */
export function timelineTabs(pages: readonly Page[]): { page: Page; tabId: string; name: string; timeline: PageTimeline }[] {
  return pages
    .filter((p) => p.deletedAt === null && !p.isTemplate)
    .flatMap((page) => page.tabs.flatMap((t) => (t.timeline ? [{ page, tabId: t.id, name: t.name, timeline: t.timeline }] : [])))
    .sort((a, b) => b.timeline.items.length - a.timeline.items.length || a.page.title.localeCompare(b.page.title, 'de'));
}

/** Eine Karte, die nicht gespeichert ist, sondern aus einer Seite oder einem Ereignis des Kalenders folgt. */
export interface DerivedItem {
  /** `id` beginnt mit „seite:“ oder „kalender:“ und trifft nie eine gespeicherte Karte. */
  item: TimelineItem;
  from: { kind: 'page'; pageId: string; field: string } | { kind: 'event'; eventId: string; repeats: boolean };
}

/** Seiten mit Datum, die auf dieser Zeitleiste noch keine Karte haben. Vorlagen, Papierkorb und die eigene Seite zählen nicht. */
export function derivedPageItems(cal: CalendarDef, pages: readonly Page[], t: PageTimeline, opts: { now?: number | null; homeId?: string | null } = {}): DerivedItem[] {
  const shown = new Set(t.items.map((i) => i.pageId));
  const out: DerivedItem[] = [];
  for (const p of pages) {
    if (p.deletedAt !== null || p.isTemplate || p.origin !== undefined || p.id === opts.homeId || shown.has(p.id)) continue;
    const hit = pageWhen(cal, p, opts.now ?? null);
    if (!hit) continue;
    out.push({
      item: newItem(`seite:${p.id}`, hit.when.start, { title: displayTitle(p), end: hit.when.end, precision: hit.when.precision, pageId: p.id }),
      from: { kind: 'page', pageId: p.id, field: hit.field },
    });
  }
  return out;
}

/**
 * Ereignisse des Kalenders, die hier noch keine Karte haben (dieselbe Seite oder derselbe Titel am selben Tag). Eine
 * Wiederholung steht einmal da, an ihrem ersten Tag.
 */
export function derivedEventItems(events: readonly WorldEvent[], t: PageTimeline, titleOf: (pageId: string) => string | null): DerivedItem[] {
  const pages = new Set(t.items.map((i) => i.pageId).filter((x) => x !== null));
  const days = new Set(t.items.map((i) => `${Math.floor(i.start / MINUTES_PER_DAY)}|${key(i.title)}`));
  const out: DerivedItem[] = [];
  for (const e of events) {
    const title = e.title.trim() || (e.pageId === null ? null : titleOf(e.pageId)) || 'Ohne Titel';
    if ((e.pageId !== null && pages.has(e.pageId)) || days.has(`${e.day}|${key(title)}`)) continue;
    const start = e.day * MINUTES_PER_DAY + (e.minute ?? 0);
    const place = e.placeId === null ? null : titleOf(e.placeId);
    out.push({
      item: newItem(`kalender:${e.id}`, start, {
        title, end: e.days > 1 ? (e.day + e.days - 1) * MINUTES_PER_DAY : null, precision: e.minute !== null && e.days === 1 ? 'time' : 'day', pageId: e.pageId, note: e.note,
        ...(place ? { place } : {}),
      }),
      from: { kind: 'event', eventId: e.id, repeats: e.repeat !== 'none' },
    });
  }
  return out;
}

/** Alles Abgeleitete einer Zeitleiste; eine Seite mit Datum und eigenem Kalender-Ereignis steht nur einmal da. */
export function derivedItems(
  cal: CalendarDef,
  input: { pages: readonly Page[]; events: readonly WorldEvent[]; now?: number | null; homeId?: string | null; titleOf: (pageId: string) => string | null },
  t: PageTimeline,
): DerivedItem[] {
  const pages = derivedPageItems(cal, input.pages, t, input);
  const have = new Set(pages.map((d) => d.item.pageId));
  return [...pages, ...derivedEventItems(input.events, t, input.titleOf).filter((d) => d.item.pageId === null || !have.has(d.item.pageId))];
}

/** „Festhalten“: aus dem Abgeleiteten wird eine gespeicherte Karte. */
export function keepDerived(t: PageTimeline, derived: DerivedItem, id: string): PageTimeline {
  return addItem(t, cleanItem({ ...derived.item, id }));
}

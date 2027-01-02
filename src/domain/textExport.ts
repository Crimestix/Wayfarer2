/**
 * „Als Text exportieren“: die Kampagne als eine lesbare Textdatei (Markdown) – zum Vorlesen für eine KI, zum Suchen
 * oder Drucken. Nur lesen, nie zurück: die Sicherung ist „Projekt exportieren“ (.weltwerk).
 *
 * Grundsätze:
 * - Nichts fällt still weg: ein unbekannter Baustein steht als Daten (JSON) da, Seiten ohne Platz im Baum kommen am Ende.
 * - Nie hinein gehören Zugänge und Schlüssel des Spielertischs, Namen und Kennungen der Spieler und der Papierkorb.
 */
import { waitLabel, waitOf } from './waits';
import { AREA_INFO, SECTION_ORDER } from './areas';
import type { BlockData } from './blocks';
import { formatClock, formatLongDate, dayIndexOf, type CalendarDef, type World } from './calendar';
import { reviveEntries, type Json } from './charDoc';
import { occurrenceText, firstOccurrence, eventTitle, repeatText, type WorldEvent } from './events';
import { groupText, reviveGroupBlock } from './groupPage';
import { formulaResults, shownValue } from './formula';
import { reviveLevels, type LevelCell } from './levels';
import { linkLabel, PAGE_LINK } from './links';
import { entryPlainLine } from './logLine';
import { markLabel, statusLabel } from './logMarks';
import type { PageMap } from './map';
import { displayTitle, kindsOf } from './pages';
import { entryPin, formatWindow, pinLabel } from './presence';
import { answerLabel, getQuestion, QUESTION_NODE, type StoryData } from './questions';
import { reviveRuleBlock } from './ruleBlocks';
import { campaignRulesMemo } from './campaignRules';
import type { RulesLookup } from './rulesPackage';
import { choiceText, effectText, ruleSummary, withNames, type TitleOf } from './ruleForm';
import { ruleNames } from './ruleNames';
import { stepLabel } from './scale';
import type { LogEntry, SessionLog } from './sessionLog';
import { untouchedSinceImport } from './srdImport';
import { boundDef, fieldsOf, findFieldSets, orphanValues, reviveStats, valueOf, valueText, type FieldSet } from './stats';
import { kindName, playStateLabel, storyKindOf } from './story';
import { formatItemWhen, sortedItems, type PageTimeline } from './timelineTab';
import { buildTree, sectionOf } from './tree';
import type { DocNode, Page, Section } from './types';

export interface TextExportInput {
  name: string;
  pages: readonly Page[];
  world: World;
  log: SessionLog;
  events: readonly WorldEvent[];
  story: StoryData;
}

export interface TextExportOptions {
  sections: ReadonlySet<Section>;
  /** Übernommene SRD-Seiten, die seither niemand geändert hat, auch schreiben. */
  untouchedSrd: boolean;
  secrets: boolean;
  /** Kalender, Ereignisse, Mitschrift, Fragen und Ideen. */
  chronicle: boolean;
}

/** Vorgabe: alles Eigene, ohne unveränderte SRD-Seiten. */
export const defaultExportOptions = (): TextExportOptions => ({ sections: new Set(SECTION_ORDER), untouchedSrd: false, secrets: true, chronicle: true });

export interface SectionCount {
  section: Section;
  own: number;
  /** Unveränderte Seiten aus dem SRD. */
  srd: number;
}

/** Wie viele Seiten je Bereich bereitstehen (ohne Papierkorb) – leere Bereiche fehlen. */
export function exportCounts(pages: readonly Page[]): SectionCount[] {
  const own = new Map<Section, number>();
  const srd = new Map<Section, number>();
  for (const p of pages) {
    if (p.deletedAt !== null) continue;
    const m = untouchedSinceImport(p) ? srd : own;
    m.set(sectionOf(p), (m.get(sectionOf(p)) ?? 0) + 1);
  }
  return SECTION_ORDER.map((section) => ({ section, own: own.get(section) ?? 0, srd: srd.get(section) ?? 0 })).filter((c) => c.own + c.srd > 0);
}

/** Seiten, die mit diesen Angaben geschrieben werden. */
export const exportPageCount = (counts: readonly SectionCount[], o: Pick<TextExportOptions, 'sections' | 'untouchedSrd'>): number =>
  counts.filter((c) => o.sections.has(c.section)).reduce((n, c) => n + c.own + (o.untouchedSrd ? c.srd : 0), 0);

interface Ctx {
  get: (id: string) => Page | undefined;
  /** Titel einer Seite, die es noch gibt. */
  title: TitleOf;
  sets: readonly FieldSet[];
  story: StoryData;
  calendar: CalendarDef | null;
  secrets: boolean;
  /** Regelwerk der Kampagne (Titel und Gewicht der Gegenstände der Gruppe). */
  rules: () => RulesLookup;
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const oneLine = (s: string): string => s.replace(/\s*\n\s*/g, ' ').trim();
const cellText = (s: string): string => s.replace(/\n+/g, ' / ').replace(/\|/g, '\\|').trim();
const link = (title: string): string => `[[${title}]]`;
const pageRef = (id: string, ctx: Ctx, fallback = 'gelöschte Seite'): string => {
  const t = ctx.title(id);
  return t === null ? fallback : link(t);
};

/** Daten als JSON-Block – für alles, was keine eigene Schreibweise hat. */
const dataBlock = (what: string, data: unknown): string => `**${what}** (Daten):\n\n\`\`\`json\n${JSON.stringify(data)}\n\`\`\``;

function table(rows: readonly (readonly string[])[]): string {
  const width = Math.max(0, ...rows.map((r) => r.length));
  if (width === 0) return '';
  const line = (r: readonly string[]) => `| ${Array.from({ length: width }, (_, i) => cellText(r[i] ?? '')).join(' | ')} |`;
  const [head, ...body] = rows;
  return [line(head ?? []), `|${' --- |'.repeat(width)}`, ...body.map(line)].join('\n');
}

// ---------------------------------------------------------------- Text

const MARKS: Record<string, [string, string]> = { bold: ['**', '**'], italic: ['*', '*'], strike: ['~~', '~~'], code: ['`', '`'] };

function inline(nodes: readonly DocNode[] | undefined, ctx: Ctx): string {
  return (nodes ?? [])
    .map((n) => {
      if (n.type === 'text') {
        const text = n.text ?? '';
        const [, lead = '', core = '', tail = ''] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text) ?? [];
        if (core === '') return text;
        let out = core;
        for (const m of n.marks ?? []) {
          const around = MARKS[m.type];
          const href = m.type === 'link' ? m.attrs?.['href'] : undefined;
          if (around) out = `${around[0]}${out}${around[1]}`;
          else if (typeof href === 'string' && href !== '') out = `[${out}](${href})`;
        }
        return `${lead}${out}${tail}`;
      }
      if (n.type === 'hardBreak') return '\n';
      if (n.type === PAGE_LINK) {
        const label = typeof n.attrs?.['label'] === 'string' ? n.attrs['label'] : '';
        const id = n.attrs?.['id'];
        const title = typeof id === 'string' ? ctx.title(id) : null;
        if (title === null) return label;
        const shown = linkLabel(title, label);
        return shown === title ? link(title) : `[[${title}|${shown}]]`;
      }
      return n.content ? inline(n.content, ctx) : blockText(n, ctx);
    })
    .join('');
}

const indent = (text: string, by: string): string => text.split('\n').map((l) => (l === '' ? l : by + l)).join('\n');
const quote = (text: string): string => text.split('\n').map((l) => (l === '' ? '>' : `> ${l}`)).join('\n');

function list(n: DocNode, ctx: Ctx, mark: (item: DocNode, i: number) => string): string {
  return (n.content ?? [])
    .map((item, i) => {
      const m = mark(item, i);
      const body = blocks(item.content, ctx, '\n');
      return `${m}${indent(body, ' '.repeat(m.length)).trimStart()}`;
    })
    .join('\n');
}

function blocks(nodes: readonly DocNode[] | undefined, ctx: Ctx, gap = '\n\n'): string {
  return (nodes ?? [])
    .map((n) => blockText(n, ctx))
    .filter((t) => t.trim() !== '')
    .join(gap);
}

function blockText(n: DocNode, ctx: Ctx): string {
  switch (n.type) {
    case 'text':
    case PAGE_LINK:
      return inline([n], ctx);
    case 'paragraph':
      return inline(n.content, ctx);
    case 'heading': {
      // Überschriften im Text stehen immer unter der Überschrift der Seite (##) und des Reiters (###).
      const level = Math.min(6, (typeof n.attrs?.['level'] === 'number' ? n.attrs['level'] : 1) + 3);
      const text = oneLine(inline(n.content, ctx));
      return text === '' ? '' : `${'#'.repeat(level)} ${text}`;
    }
    case 'bulletList':
      return list(n, ctx, () => '- ');
    case 'orderedList': {
      const start = typeof n.attrs?.['start'] === 'number' ? n.attrs['start'] : 1;
      return list(n, ctx, (_, i) => `${start + i}. `);
    }
    case 'taskList':
      return list(n, ctx, (item) => (item.attrs?.['checked'] === true ? '- [x] ' : '- [ ] '));
    case 'blockquote':
      return quote(blocks(n.content, ctx));
    case 'codeBlock':
      return `\`\`\`\n${(n.content ?? []).map((c) => c.text ?? '').join('')}\n\`\`\``;
    case 'horizontalRule':
      return '* * *';
    case 'secret': {
      const body = ctx.secrets ? blocks(n.content, ctx) : '';
      return body === '' ? '' : quote(`**Geheimnis:**\n${body}`);
    }
    case 'callout': {
      const body = blocks(n.content, ctx);
      return body === '' ? '' : quote(`**Hinweis:**\n${body}`);
    }
    case 'detailsSummary': {
      const text = oneLine(inline(n.content, ctx));
      return text === '' ? '' : `**▸ ${text}**`;
    }
    case 'table':
      return table((n.content ?? []).map((row) => (row.content ?? []).map((c) => blocks(c.content, ctx, '\n'))));
    case 'image': {
      const a = n.attrs ?? {};
      const name = [a['alt'], a['title'], a['file']].find((x): x is string => typeof x === 'string' && x !== '') ?? '';
      return `[Bild${name ? `: ${name}` : ''}]`;
    }
    case 'scale':
      return isObj(n.attrs?.['scale']) ? moduleText({ ...n.attrs['scale'], kind: 'scale' }, ctx) : '';
    case QUESTION_NODE: {
      const id = n.attrs?.['questionId'];
      const q = getQuestion(ctx.story, typeof id === 'string' ? id : null);
      const draft = n.attrs?.['draft'];
      if (!q) return typeof draft === 'string' && draft !== '' ? `**Frage:** ${draft}` : '';
      return `**Frage:** ${oneLine(q.text) || 'ohne Text'} – ${answerLabel(q.answer)}${q.note.trim() ? ` · Was folgt daraus? ${oneLine(q.note)}` : ''}`;
    }
    case 'wwBlock':
      return isObj(n.attrs?.['data']) ? moduleText(n.attrs['data'], ctx) : '';
    default:
      // Rahmen wie Spalten, Aufklapper, Wertekasten: ihr Inhalt zählt. Unbekanntes ohne Inhalt als Daten.
      if (n.content) return blocks(n.content, ctx);
      return n.attrs && Object.keys(n.attrs).length > 0 ? dataBlock(`Baustein „${n.type}“`, n.attrs) : '';
  }
}

// ---------------------------------------------------------------- Bausteine

function levelCell(cell: LevelCell | undefined, ctx: Ctx): string {
  if (cell === undefined) return '';
  if (!Array.isArray(cell)) return String(cell);
  return cell.map((l) => `${pageRef(l.id, ctx, l.label)}${l.note ? ` (${l.note})` : ''}`).join(', ');
}

function statsText(raw: unknown, ctx: Ctx): string {
  const stats = reviveStats(raw);
  const def = boundDef(stats, ctx.sets);
  const fields = fieldsOf(stats, def);
  const results = formulaResults(stats, fields);
  const title = stats.title.trim();
  if (stats.define) {
    const names = fields.map((f) => `${f.name}${f.expr ? ` = ${f.expr}` : ''}`).join(', ');
    return `**Feldliste${title ? ` „${title}“` : ''}:** ${names}`;
  }
  const lines = fields.flatMap((f) => {
    const value = valueOf(stats, f);
    const text = oneLine(f.type === 'pool' ? valueText(value) : shownValue(f, value, results[f.id]).text);
    return text === '' ? [] : [`- ${f.name}: ${text}`];
  });
  for (const o of orphanValues(stats, fields)) lines.push(`- ${o.name || 'ohne Namen'} (nicht mehr in der Feldliste): ${oneLine(valueText(o.value))}`);
  return lines.length === 0 ? '' : `**Werte${title ? ` „${title}“` : ''}:**\n${lines.join('\n')}`;
}

/** Wert einer Figur: Kennungen von Seiten werden zu ihrem Titel, auch tief in Listen. */
function charValue(v: Json, ctx: Ctx): string {
  if (typeof v === 'string') return ctx.get(v) ? pageRef(v, ctx, v) : oneLine(v);
  if (Array.isArray(v)) return v.map((x) => charValue(x, ctx)).join(', ');
  if (typeof v === 'object' && v !== null) return Object.entries(v).map(([k, x]) => `${k} ${charValue(x, ctx)}`).join(', ');
  return String(v);
}

function characterText(raw: Record<string, unknown>, ctx: Ctx): string {
  const entries = isObj(raw['char']) ? reviveEntries(raw['char']['e']) : null;
  if (!entries) return '**Spielerfigur:** (Angaben nicht lesbar)';
  const lines = Object.keys(entries)
    .sort((a, b) => a.localeCompare(b, 'de', { numeric: true }))
    .flatMap((path) => {
      const v = entries[path]?.v;
      return v === undefined || v === null || v === '' || path === 'img' ? [] : [`- ${path}: ${charValue(v, ctx)}`];
    });
  return lines.length === 0 ? '' : `**Spielerfigur** (gespeicherte Angaben):\n${lines.join('\n')}`;
}

function ruleText(raw: unknown, ctx: Ctx): string {
  const rule = reviveRuleBlock(raw);
  if (!rule) return dataBlock('Regelbaustein', raw);
  const lines = [`**Regelbaustein:** ${ruleSummary(rule, ctx.title)}`];
  for (const c of rule.choices) lines.push(`- Wahl: ${choiceText(c, ctx.title, [], rule.effects)}`);
  for (const e of rule.effects) lines.push(`- Wirkung: ${effectText(e, ctx.title, rule.effects)}`);
  return lines.join('\n');
}

/** Ein Baustein der Seitenleiste oder im Text. Jede Art, die hier fehlt, steht als Daten da. */
function moduleText(raw: Record<string, unknown>, ctx: Ctx): string {
  const b = raw as unknown as BlockData;
  switch (b.kind) {
    case 'image':
      return b.file || b.caption ? `[Bild${b.caption ? `: ${oneLine(b.caption)}` : ''}]` : '';
    case 'fields':
      return (b.rows ?? [])
        .filter((r) => r.name.trim() !== '' || r.value.trim() !== '')
        .map((r) => `- ${r.name.trim() || 'ohne Namen'}: ${oneLine(r.value)}`.trimEnd())
        .join('\n');
    case 'meter':
      return `**${b.label.trim() || 'Meter'}:** ${b.value} von ${b.max}`;
    case 'scale': {
      const steps = b.steps ?? [];
      const all = steps.map((_, i) => stepLabel(steps, i)).join(' · ');
      return `**${b.title.trim() || 'Skala'}:** ${b.value === null || b.value === undefined ? 'nichts gewählt' : stepLabel(steps, b.value)} (Stufen: ${all})`;
    }
    case 'inn': {
      const stays = (b.inn.stays ?? []).map((s) => `- Gebucht: ${s.count} × ${b.inn.rooms[s.row]?.name ?? 'Zimmer'}, ${s.nights} Nächte, ${s.total} ${s.unit}`);
      return [blockText(b.inn.original, ctx), stays.join('\n')].filter((t) => t !== '').join('\n\n');
    }
    case 'embed':
      return b.source ? `(Hier eingebettet: ein Baustein von ${pageRef(b.source.page, ctx)})` : '';
    case 'stats':
      return statsText(b.stats, ctx);
    case 'encounter': {
      const lines = b.enc.groups.map((g) => {
        const hurt = b.enc.foes.filter((f) => f.group === g.id && (f.hp !== null || f.down));
        const state = hurt.map((f) => `Nr. ${f.n} ${f.down ? 'ausgeschaltet' : `${f.hp} TP`}`).join(', ');
        return `- ${g.count} × ${pageRef(g.page, ctx)}${state ? ` (${state})` : ''}`;
      });
      return lines.length === 0 ? '' : `**Begegnung:**\n${lines.join('\n')}`;
    }
    case 'levels': {
      const l = reviveLevels(b.levels);
      const body = l.rows.map((r) => [String(r.level), ...l.columns.map((c) => levelCell(r.cells[c.id], ctx))]);
      if (body.length === 0) return '';
      return `**Stufen${l.title.trim() ? ` „${l.title.trim()}“` : ''}:**\n\n${table([['Stufe', ...l.columns.map((c) => c.name)], ...body])}`;
    }
    case 'character':
      return characterText(raw, ctx);
    case 'group': {
      const group = reviveGroupBlock(raw);
      return group ? groupText(group.group.e, ctx.rules()) : '**Gruppe:** (Angaben nicht lesbar)';
    }
    case 'rule':
      return ruleText(raw['rule'], ctx);
    default:
      return dataBlock(`Baustein „${String(raw['kind'] ?? 'unbekannt')}“`, raw);
  }
}

function mapText(m: PageMap, ctx: Ctx): string {
  const lines: string[] = [];
  const pinName = new Map<string, string>();
  const named = (name: string, pageId: string | null): string => {
    const own = oneLine(name);
    const ref = pageId === null ? '' : pageRef(pageId, ctx, '');
    return own !== '' && ref !== '' && ref !== link(own) ? `${own} → ${ref}` : ref || own || 'ohne Namen';
  };
  for (const p of m.pins) {
    const text = named(p.sync && p.pageId !== null && ctx.title(p.pageId) !== null ? '' : p.name, p.pageId);
    pinName.set(p.id, text);
    lines.push(`- Pin: ${text}`);
  }
  for (const s of m.shapes) lines.push(`- ${s.kind === 'path' ? 'Weg' : 'Gebiet'}: ${named(s.name, s.pageId)}`);
  for (const l of m.labels) lines.push(`- Beschriftung: ${named(l.text, l.pageId)}`);
  for (const l of m.links) lines.push(`- Verbindung: ${pinName.get(l.a) ?? '?'} – ${pinName.get(l.b) ?? '?'}${l.note.trim() ? ` (${oneLine(l.note)})` : ''}`);
  return lines.length === 0 ? '' : `**Karte:**\n${lines.join('\n')}`;
}

function timelineText(t: PageTimeline, ctx: Ctx): string {
  const lane = new Map(t.lanes.map((l) => [l.id, l.name]));
  const lines = sortedItems(t.items, ctx.calendar ?? undefined)
    .map((i) => {
      const when = ctx.calendar ? formatItemWhen(ctx.calendar, i) : `Tag ${dayIndexOf(i.start)}${i.end === null ? '' : ` bis ${dayIndexOf(i.end)}`}`;
      const ref = i.pageId === null ? '' : pageRef(i.pageId, ctx, '');
      const laneName = i.laneId === null ? '' : (lane.get(i.laneId) ?? '').trim();
      const extra = [i.era ? 'Zeitalter' : '', laneName, oneLine(i.place ?? '')].filter((x) => x !== '').join(', ');
      return `- ${when}: ${oneLine(i.title) || ref || 'ohne Titel'}${extra ? ` (${extra})` : ''}${ref && oneLine(i.title) !== '' ? ` → ${ref}` : ''}${i.note.trim() ? ` – ${oneLine(i.note)}` : ''}`;
    });
  return lines.length === 0 ? '' : `**Zeitleiste:**\n${lines.join('\n')}`;
}

// ---------------------------------------------------------------- Seiten

function pageText(page: Page, path: readonly string[], ctx: Ctx): string {
  const meta: string[] = [];
  const add = (name: string, text: string) => {
    if (text.trim() !== '') meta.push(`- ${name}: ${text}`);
  };
  add('Liegt unter', path.join(' › '));
  add('Auch genannt', page.aliases.join(', '));
  add('Art', kindsOf(page, ctx.get).map(displayTitle).join(', '));
  if (page.story) {
    const kind = storyKindOf(page);
    if (kind) add('Teil der Geschichte', kindName(ctx.story.kindNames, kind));
    if (page.playState) add('Spielstand', playStateLabel(page.playState));
  }
  add('Kurzfassung', oneLine(page.summary));
  add('Erscheint auch unter', page.placements.map((p) => pageRef(p.parentId, ctx, '')).filter((t) => t !== '').join(', '));
  const lookup = { get: ctx.get };
  const wait = page.story ? waitOf(page) : null;
  if (wait) add('Wartet bei', waitLabel(wait, lookup.get) ?? 'gibt es nicht mehr');
  if (page.window) add('Zeitfenster', formatWindow(page.window, ctx.calendar));
  if (page.presence?.mode === 'moving') {
    add('Tagesablauf', page.presence.routine.map((r) => `${formatWindow(r, ctx.calendar)}: ${pinLabel(entryPin(r), lookup.get) ?? 'unbekannter Ort'}`).join('; '));
  }
  if (page.playerHidden) add('Für Spieler', 'ausgeblendet');

  const parts = [`## ${oneLine(displayTitle(page))}`, meta.join('\n')];
  parts.push(...page.blocks.map((b) => moduleText(b as unknown as Record<string, unknown>, ctx)));
  parts.push(blocks(page.content.content, ctx));
  for (const t of page.tabs) {
    const body = [t.map ? mapText(t.map, ctx) : '', t.timeline ? timelineText(t.timeline, ctx) : '', blocks(t.content.content, ctx)].filter((x) => x.trim() !== '');
    if (body.length > 0) parts.push(`### Reiter: ${oneLine(t.name) || 'ohne Namen'}`, ...body);
  }
  return parts.filter((x) => x.trim() !== '').join('\n\n');
}

/** Seiten eines Bereichs in der Reihenfolge des Baums, jede mit ihrem Pfad. */
function orderedPages(pages: readonly Page[]): { page: Page; path: string[]; section: Section }[] {
  const tree = buildTree(pages);
  const out: { page: Page; path: string[]; section: Section }[] = [];
  const seen = new Set<string>();
  const visit = (page: Page, path: string[], section: Section) => {
    if (seen.has(page.id)) return;
    seen.add(page.id);
    out.push({ page, path, section });
    for (const c of tree.children(page.id, section)) visit(c, [...path, displayTitle(page)], section);
  };
  for (const s of SECTION_ORDER) for (const root of tree.children(null, s)) visit(root, [], s);
  // Seiten, die der Baum nicht erreicht (Kreis aus Eltern in beschädigten Daten), gehen nicht verloren.
  for (const p of pages) if (p.deletedAt === null && !seen.has(p.id)) visit(p, [], sectionOf(p));
  return out;
}

// ---------------------------------------------------------------- Chronik

const when = (cal: CalendarDef | null, time: number): string => `${cal ? formatLongDate(cal, dayIndexOf(time)) : `Tag ${dayIndexOf(time)}`}, ${formatClock(time)}`;

function logText(e: LogEntry, ctx: Ctx): string {
  const status = statusLabel(e.mark, e.status);
  const kind = [e.mark === null ? '' : markLabel(e.mark), status].filter((x) => x !== '').join(', ');
  const place = e.placeId === null ? null : ctx.title(e.placeId);
  return `- ${when(ctx.calendar, e.time)}${place ? ` (${place})` : ''}: ${kind ? `[${kind}] ` : ''}${oneLine(entryPlainLine(e, ctx.title))}${e.undone ? ' (zurückgenommen)' : ''}`;
}

function chronicleText(input: TextExportInput, ctx: Ctx): string[] {
  const out: string[] = [];
  const { world, log, events, story } = input;
  const cal = ctx.calendar;
  const now: string[] = [];
  if (cal) {
    now.push(`- Heute: ${when(cal, world.now)}`, `- Monate: ${cal.months.map((m) => m.name).join(', ')}`, `- Wochentage: ${cal.weekdays.join(', ')}`);
  }
  if (world.placeId !== null && ctx.title(world.placeId) !== null) now.push(`- Die Gruppe ist hier: ${pageRef(world.placeId, ctx)}`);
  if (now.length > 0) out.push(`## Zeit und Ort\n\n${now.join('\n')}`);

  if (events.length > 0) {
    const lines = [...events].sort((a, b) => a.day - b.day || (a.minute ?? -1) - (b.minute ?? -1)).map((e) => {
      const date = cal ? occurrenceText(cal, firstOccurrence(e)) : `Tag ${e.day}`;
      const refs = [e.placeId !== null ? `Ort ${pageRef(e.placeId, ctx)}` : '', e.pageId !== null ? `Seite ${pageRef(e.pageId, ctx)}` : '', cal ? repeatText(cal, e) : ''].filter((x) => x !== '');
      return `- ${date}: ${eventTitle(e)}${refs.length ? ` (${refs.join(', ')})` : ''}${e.note.trim() ? ` – ${oneLine(e.note)}` : ''}`;
    });
    out.push(`## Ereignisse\n\n${lines.join('\n')}`);
  }

  const bySession = new Map<string | null, LogEntry[]>();
  const known = new Set(log.sessions.map((s) => s.id));
  for (const e of log.entries) {
    const key = e.sessionId !== null && known.has(e.sessionId) ? e.sessionId : null;
    bySession.set(key, [...(bySession.get(key) ?? []), e]);
  }
  for (const s of [...log.sessions].sort((a, b) => a.number - b.number)) {
    const head = `## Session ${s.number}${s.title.trim() ? `: ${oneLine(s.title)}` : ''}${s.realDate ? ` (${s.realDate})` : ''}`;
    out.push([head, (bySession.get(s.id) ?? []).map((e) => logText(e, ctx)).join('\n')].filter((x) => x !== '').join('\n\n'));
  }
  const loose = bySession.get(null) ?? [];
  if (loose.length > 0) out.push(`## Mitschrift ohne Session\n\n${loose.map((e) => logText(e, ctx)).join('\n')}`);

  if (story.questions.length > 0) {
    out.push(`## Fragen\n\n${story.questions.map((q) => `- ${oneLine(q.text) || 'ohne Text'} – ${answerLabel(q.answer)}${q.note.trim() ? ` · Was folgt daraus? ${oneLine(q.note)}` : ''}`).join('\n')}`);
  }
  if (story.ideas.length > 0) out.push(`## Ideen\n\n${story.ideas.map((i) => `- ${oneLine(i.text)}`).join('\n')}`);
  return out;
}

// ---------------------------------------------------------------- Alles

/** Die Kampagne als Text. `date`: Tag des Exports, wie er oben steht. */
export function buildTextExport(input: TextExportInput, options: TextExportOptions, date: string): string {
  const byId = new Map(input.pages.map((p) => [p.id, p]));
  const get = (id: string) => byId.get(id);
  const rules = campaignRulesMemo();
  const ctx: Ctx = {
    get,
    title: withNames((id) => {
      const p = byId.get(id);
      return p && p.deletedAt === null ? displayTitle(p) : null;
    }, () => ruleNames(rules(input.pages))),
    sets: findFieldSets(input.pages),
    story: input.story,
    calendar: input.world.calendar,
    secrets: options.secrets,
    rules: () => rules(input.pages),
  };

  const all = orderedPages(input.pages).filter((x) => options.sections.has(x.section));
  const chosen = options.untouchedSrd ? all : all.filter((x) => !untouchedSinceImport(x.page));
  const left = all.length - chosen.length;
  const out: string[] = [];
  for (const s of SECTION_ORDER) {
    const list = chosen.filter((x) => x.section === s);
    if (list.length > 0) out.push(`# ${AREA_INFO[s].name}`, ...list.map((x) => pageText(x.page, x.path, ctx)));
  }
  if (options.chronicle) {
    const c = chronicleText(input, ctx);
    if (c.length > 0) out.push('# Chronik', ...c);
  }

  const missing = SECTION_ORDER.filter((s) => !options.sections.has(s) && input.pages.some((p) => p.deletedAt === null && sectionOf(p) === s)).map((s) => AREA_INFO[s].name);
  const notes = [
    `- Stand: ${date}, aus Weltwerk. ${chosen.length} Seiten.`,
    '- Jede Seite beginnt mit „## Titel“, der Bereich mit „# Name“. „[[Titel]]“ ist ein Verweis auf eine andere Seite.',
    ...(left > 0 ? [`- ${left} unveränderte Seiten aus dem SRD 5.2.1 fehlen hier.`] : []),
    ...(missing.length > 0 ? [`- Nicht dabei: ${missing.join(', ')}.`] : []),
    ...(options.secrets ? ['- „Geheimnis“: wissen die Spieler nicht.'] : ['- Geheimnis-Blöcke sind ausgelassen.']),
    ...(options.chronicle ? [] : ['- Die Chronik (Mitschrift, Ereignisse, Fragen, Ideen) ist ausgelassen.']),
    '- Bilder und der Papierkorb sind nie dabei.',
  ];
  return `${[`Kampagne „${input.name}“`, notes.join('\n'), ...out].join('\n\n')}\n`;
}

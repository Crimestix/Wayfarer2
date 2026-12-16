import { DEFAULT_PIN_COLOR, FULL_ZOOM, normalizeZoom, type LabelVisibility, type MapPin, type MapShape, type PageMap, type ZoomRange } from '../domain/map';
import { newPage } from '../domain/pages';
import {
  cleanItem, cleanOpacity, DEFAULT_ERA_ICON, DEFAULT_ITEM_ICON, DEFAULT_OPACITY, DEFAULT_TIMELINE_COLOR, EMPTY_TIMELINE, newLane,
  type PageTimeline, type TimelineItem, type TimelineLane, type TimelinePrecision,
} from '../domain/timelineTab';
import { EMPTY_DOC, type DocNode, type FieldRow, type MeterStyle, type Page, type PageTab, type SidebarBlock } from '../domain/types';

/*
 * Übernahme einer LegendKeeper-Sicherung (.lk = gzip-gepacktes JSON, „version 1“).
 * Reine Funktionen: Entpacken und Bilder-Herunterladen erledigt der Aufrufer.
 *
 * Bilder liegen bei LegendKeeper im Netz. Beim Umwandeln steht zunächst die Adresse
 * im Feld „file“ (Banner, Seitenleiste, Text); `applyImageFiles` ersetzt sie danach
 * durch die heruntergeladenen Dateinamen.
 */

export interface LkDocument {
  name: string;
  type: string;
  isHidden: boolean;
  isFirst: boolean;
  pos: string;
  content: unknown;
  id: string;
  map: unknown;
  presentation: unknown;
  /** Daten einer Zeitleiste (Spuren und Ereignisse), wo immer sie im Reiter stehen; sonst null. */
  timeline: Json | null;
}

interface LkProperty {
  type: string;
  title: string;
  pos: string;
  data: unknown;
}

export interface LkResource {
  id: string;
  name: string;
  parentId: string | null;
  pos: string;
  iconGlyph: string;
  isHidden: boolean;
  tags: string[];
  banner: { url: string; yPosition: number } | null;
  properties: LkProperty[];
  documents: LkDocument[];
}

export interface LkExport {
  resources: LkResource[];
}

export interface ImportReport {
  pages: number;
  images: number;
  /** Reiter, die nicht übernommen werden konnten (Tafeln; Karten ohne Bild; Zeitleisten ohne lesbare Daten). */
  skippedTabs: { page: string; tab: string; kind: string }[];
}

export interface ImportResult {
  pages: Page[];
  report: ImportReport;
}

type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const LK_ASSET = /^https:\/\/[a-z0-9.-]*legendkeeper\.com\//i;

/**
 * LegendKeeper speichert eine Zeitleiste als `{ events, lanes, … }` (so auch sein freier Zeitleisten-Baukasten).
 * In der Sicherung kann das im Inhalt des Reiters oder daneben stehen – gesucht wird an allen bekannten Stellen.
 */
function findTimelineData(d: Json): Json | null {
  const spots = [d['content'], d['timeline'], d['time'], d['data'], d['presentation'], d];
  for (const spot of spots) {
    if (!isObj(spot)) continue;
    if (Array.isArray(spot['events'])) return spot;
    for (const inner of Object.values(spot)) if (isObj(inner) && Array.isArray(inner['events'])) return inner;
  }
  return null;
}

/** Prüft das gelesene JSON und nimmt nur, was gebraucht wird. Wirft bei fremden Dateien. */
export function parseLkExport(raw: unknown): LkExport {
  if (!isObj(raw) || !Array.isArray(raw['resources'])) {
    throw new Error('Das ist keine LegendKeeper-Sicherung (.lk).');
  }
  const resources: LkResource[] = [];
  for (const r of raw['resources']) {
    if (!isObj(r) || typeof r['id'] !== 'string') continue;
    const banner = isObj(r['banner']) && r['banner']['enabled'] !== false && typeof r['banner']['url'] === 'string' && r['banner']['url'] !== ''
      ? { url: r['banner']['url'], yPosition: Number(r['banner']['yPosition']) || 50 }
      : null;
    resources.push({
      id: r['id'],
      name: str(r['name']),
      parentId: typeof r['parentId'] === 'string' ? r['parentId'] : null,
      pos: str(r['pos']),
      iconGlyph: str(r['iconGlyph']),
      isHidden: r['isHidden'] === true,
      tags: arr(r['tags']).filter((t): t is string => typeof t === 'string'),
      banner,
      properties: arr(r['properties']).filter(isObj).map((p) => ({
        type: str(p['type']),
        title: str(p['title']),
        pos: str(p['pos']),
        data: p['data'],
      })),
      documents: arr(r['documents']).filter(isObj).map((d) => ({
        name: str(d['name']),
        type: str(d['type']),
        isHidden: d['isHidden'] === true,
        isFirst: d['isFirst'] === true,
        pos: str(d['pos']),
        content: d['content'],
        id: str(d['id']),
        map: d['map'],
        presentation: d['presentation'],
        timeline: str(d['type']) === 'time' ? findTimelineData(d) : null,
      })),
    });
  }
  return { resources };
}

/** LegendKeeper sortiert mit Zeichenketten-Positionen; verglichen wird Zeichen für Zeichen. */
const byPos = (a: { pos: string }, b: { pos: string }) => (a.pos < b.pos ? -1 : a.pos > b.pos ? 1 : 0);

const ICONS: Record<string, string> = {
  user: 'user', 'user-large': 'user', 'people-group': 'users', users: 'users', family: 'users', 'people-arrows': 'users',
  'map-pin': 'map-pin', 'location-pin': 'map-pin', map: 'map', house: 'house', 'house-building': 'house',
  city: 'building', 'place-of-worship': 'church', dungeon: 'castle', calendar: 'calendar', 'calendar-lines': 'calendar',
  sparkles: 'sparkles', gem: 'gem', file: 'file', 'file-lines': 'file-text', scroll: 'scroll', book: 'book',
  'book-sparkles': 'book', 'earth-africa': 'globe', 'earth-asia': 'globe', 'earth-americas': 'globe',
  'earth-europe': 'globe', 'earth-oceania': 'globe', 'planet-moon': 'orbit', 'planet-ringed': 'orbit', galaxy: 'orbit',
  comet: 'star', infinity: 'orbit', 'hands-holding-heart': 'heart', 'star-and-crescent': 'moon', 'dice-d20': 'dice',
  exclamation: 'warning', dragon: 'flame', 'skull-cow': 'skull', skull: 'skull', 'island-tropical': 'waves',
  'hat-wizard': 'wand', hourglass: 'hourglass', pickaxe: 'pickaxe', mountains: 'mountain', mountain: 'mountain',
  sun: 'sun', moon: 'moon', sailboat: 'sailboat', ship: 'ship', trees: 'trees', tree: 'tree-pine', seedling: 'sprout',
  alien: 'ghost', ghost: 'ghost', crown: 'crown', shield: 'shield', sword: 'sword', castle: 'castle', store: 'store',
  flag: 'flag', key: 'key', compass: 'compass', church: 'church', landmark: 'landmark', star: 'star',
  swords: 'swords', 'swords-laser': 'swords', 'sword-crossed': 'swords', axe: 'axe', 'axe-battle': 'axe', bow: 'target',
  'bow-arrow': 'target', fire: 'flame', 'fire-flame-curved': 'flame', flame: 'flame', wheat: 'wheat', 'wheat-awn': 'wheat',
  handshake: 'handshake', 'handshake-simple': 'handshake', gavel: 'gavel', 'scale-balanced': 'scale', coins: 'coins',
  'sack-dollar': 'coins', gift: 'gift', heart: 'heart', baby: 'baby', 'person-pregnant': 'baby', masks: 'drama',
  'masks-theater': 'drama', mask: 'drama', clock: 'clock', 'clock-rotate-left': 'clock', bolt: 'zap', 'cloud-bolt': 'cloud-lightning',
  snowflake: 'snowflake', droplet: 'droplet', water: 'waves', tornado: 'tornado', bomb: 'bomb', 'wand-sparkles': 'wand-sparkles',
  wand: 'wand', 'wand-magic': 'wand', 'wand-magic-sparkles': 'wand-sparkles', anchor: 'anchor', tent: 'tent', 'campground': 'tent',
  'flag-pennant': 'flag', 'chess-rook': 'castle', 'tower-observation': 'castle', 'building-columns': 'landmark', feather: 'feather',
  'feather-pointed': 'feather', eye: 'eye', lightbulb: 'lightbulb', lock: 'lock', bone: 'bone', bug: 'bug', paw: 'dog',
  dog: 'dog', cat: 'cat', crow: 'bird', dove: 'bird', fish: 'fish', 'hammer-war': 'hammer', hammer: 'hammer', anvil: 'anvil',
  'flask': 'flask', 'flask-round-potion': 'flask', 'mug-hot': 'beer', 'beer-mug': 'beer', 'wine-glass': 'wine', utensils: 'utensils',
  footprints: 'footprints', 'shoe-prints': 'footprints', route: 'route', signpost: 'signpost', 'sign-post': 'signpost',
  'calendar-days': 'calendar', 'calendar-star': 'calendar', telescope: 'telescope', 'person': 'user', 'chess-king': 'crown',
};

export function lkIcon(glyph: string): string {
  const name = glyph.replace(/^fa[srlb]? fa-/, '').trim();
  return ICONS[name] ?? 'file';
}

/** Symbol eines Zeitleisten-Ereignisses; Unbekanntes wird zum Kalenderblatt (bzw. zur Sanduhr bei Zeitaltern). */
function lkEventIcon(glyph: string, era: boolean): string {
  const icon = lkIcon(glyph);
  return icon === 'file' && glyph.replace(/^fa[srlb]? fa-/, '').trim() !== 'file' ? (era ? DEFAULT_ERA_ICON : DEFAULT_ITEM_ICON) : icon;
}

/** LegendKeepers „detail“ (1 Jahr, 2 Monat, 3 Tag, 4 Uhrzeit) als Genauigkeit; ohne Angabe tagesgenau. */
function lkPrecision(detail: unknown): TimelinePrecision {
  return detail === 1 ? 'year' : detail === 2 ? 'month' : detail === 4 ? 'time' : 'day';
}

// ---------------------------------------------------------------- Text

const MARKS: Record<string, string> = { strong: 'bold', em: 'italic', underline: 'underline', strike: 'strike', code: 'code' };
const CALLOUT_KINDS: Record<string, string> = { info: 'info', note: 'note', success: 'idea', tip: 'idea', warning: 'danger', error: 'danger' };

interface Ctx {
  ids: Set<string>;
  /** Infokästen im Text wandern in die Seitenleiste. */
  blocks: SidebarBlock[];
  makeId: () => string;
}

function convertMarks(raw: unknown): DocNode['marks'] {
  const out: NonNullable<DocNode['marks']> = [];
  for (const m of arr(raw)) {
    if (!isObj(m)) continue;
    const type = str(m['type']);
    if (MARKS[type]) out.push({ type: MARKS[type] });
    else if (type === 'link' && isObj(m['attrs']) && typeof m['attrs']['href'] === 'string') {
      out.push({ type: 'link', attrs: { href: m['attrs']['href'] } });
    }
  }
  return out.length ? out : undefined;
}

function paragraph(content?: DocNode[]): DocNode {
  return content && content.length ? { type: 'paragraph', content } : { type: 'paragraph' };
}

const INLINE = new Set(['text', 'hardBreak', 'pageLink']);

/** Lose Inline-Knoten in Absätze packen, damit jeder Block gültig ist. */
function asBlocks(nodes: DocNode[]): DocNode[] {
  const out: DocNode[] = [];
  let run: DocNode[] = [];
  const flush = () => {
    if (run.length) out.push(paragraph(run));
    run = [];
  };
  for (const n of nodes) {
    if (INLINE.has(n.type)) run.push(n);
    else {
      flush();
      out.push(n);
    }
  }
  flush();
  return out;
}

function blocksOf(raw: unknown, ctx: Ctx): DocNode[] {
  return asBlocks(arr(raw).flatMap((c) => convertNode(c, ctx)));
}

function inlineOf(raw: unknown, ctx: Ctx): DocNode[] {
  const out: DocNode[] = [];
  for (const n of arr(raw).flatMap((c) => convertNode(c, ctx))) {
    if (INLINE.has(n.type)) out.push(n);
    else out.push(...inlineFromBlock(n));
  }
  return out;
}

/** Aus einem Block nur den Text holen (z. B. Bild in einer Überschrift → weg). */
function inlineFromBlock(n: DocNode): DocNode[] {
  if (INLINE.has(n.type)) return [n];
  return (n.content ?? []).flatMap(inlineFromBlock);
}

function image(url: string): DocNode {
  return { type: 'image', attrs: { file: url, src: null, alt: null, title: null } };
}

function convertNode(raw: unknown, ctx: Ctx): DocNode[] {
  if (!isObj(raw)) return [];
  const type = str(raw['type']);
  const attrs = isObj(raw['attrs']) ? raw['attrs'] : {};
  const content = raw['content'];
  switch (type) {
    case 'text': {
      const text = str(raw['text']);
      if (text === '') return [];
      const marks = convertMarks(raw['marks']);
      return [marks ? { type: 'text', text, marks } : { type: 'text', text }];
    }
    case 'hardBreak':
      return [{ type: 'hardBreak' }];
    case 'paragraph':
      return [paragraph(inlineOf(content, ctx))];
    case 'heading': {
      const level = Math.min(3, Math.max(1, Number(attrs['level']) || 2));
      const inner = inlineOf(content, ctx);
      return [inner.length ? { type: 'heading', attrs: { level }, content: inner } : { type: 'heading', attrs: { level } }];
    }
    case 'bulletList':
    case 'orderedList': {
      const items = arr(content).flatMap((c) => convertNode(c, ctx)).filter((n) => n.type === 'listItem');
      if (!items.length) return [];
      const node: DocNode = { type: type, content: items };
      if (type === 'orderedList') node.attrs = { start: Number(attrs['start']) || 1 };
      return [node];
    }
    case 'listItem': {
      const inner = blocksOf(content, ctx);
      if (!inner.length || inner[0]?.type !== 'paragraph') inner.unshift(paragraph());
      return [{ type: 'listItem', content: inner }];
    }
    case 'blockquote': {
      const inner = blocksOf(content, ctx);
      return [{ type: 'blockquote', content: inner.length ? inner : [paragraph()] }];
    }
    case 'rule':
    case 'horizontalRule':
      return [{ type: 'horizontalRule' }];
    case 'codeBlock': {
      const text = arr(content).map((c) => (isObj(c) ? str(c['text']) : '')).join('');
      return [text ? { type: 'codeBlock', content: [{ type: 'text', text }] } : { type: 'codeBlock' }];
    }
    case 'table': {
      const rows = arr(content).flatMap((c) => convertNode(c, ctx)).filter((n) => n.type === 'tableRow');
      return rows.length ? [{ type: 'table', content: rows }] : [];
    }
    case 'tableRow': {
      const cells = arr(content).flatMap((c) => convertNode(c, ctx)).filter((n) => n.type === 'tableCell' || n.type === 'tableHeader');
      return cells.length ? [{ type: 'tableRow', content: cells }] : [];
    }
    case 'tableCell':
    case 'tableHeader': {
      const inner = blocksOf(content, ctx);
      const colwidth = Array.isArray(attrs['colwidth']) && attrs['colwidth'].every((w) => typeof w === 'number') ? attrs['colwidth'] : null;
      return [{
        type,
        attrs: { colspan: Number(attrs['colspan']) || 1, rowspan: Number(attrs['rowspan']) || 1, colwidth },
        content: inner.length ? inner : [paragraph()],
      }];
    }
    case 'mention': {
      const id = str(attrs['id']);
      const label = str(attrs['text']) || str(attrs['alias']);
      return [{ type: 'pageLink', attrs: { id: ctx.ids.has(id) ? id : null, label } }];
    }
    case 'panel': {
      const inner = blocksOf(content, ctx);
      return [{ type: 'callout', attrs: { kind: CALLOUT_KINDS[str(attrs['panelType'])] ?? 'info' }, content: inner.length ? inner : [paragraph()] }];
    }
    case 'mediaSingle':
      return arr(content).flatMap((c) => convertNode(c, ctx));
    case 'media': {
      const url = str(attrs['url']);
      return url ? [image(url)] : [];
    }
    case 'bodiedExtension': {
      const inner = blocksOf(content, ctx);
      if (str(attrs['extensionKey']) === 'block-secret') {
        return [{ type: 'secret', content: inner.length ? inner : [paragraph()] }];
      }
      return inner;
    }
    case 'extension':
      return convertExtension(attrs, ctx);
    case 'infoboxPm':
      for (const row of arr(content)) {
        if (isObj(row) && isObj(row['attrs'])) addProperty(ctx.blocks, row['attrs']['value'], ctx);
      }
      return [];
    default:
      // Unbekannt: Inhalt behalten, Hülle weglassen.
      return arr(content).flatMap((c) => convertNode(c, ctx));
  }
}

function convertExtension(attrs: Json, ctx: Ctx): DocNode[] {
  const params = isObj(attrs['parameters']) ? attrs['parameters'] : {};
  switch (str(attrs['extensionKey'])) {
    case 'block-image': {
      const url = str(params['url']);
      return url ? [image(url)] : [];
    }
    case 'block-meter': {
      const style: MeterStyle = str(params['mode']) === 'bar' ? 'bar' : 'pips';
      for (const item of arr(params['items'])) {
        if (!isObj(item)) continue;
        const max = Math.max(1, Number(item['max']) || 1);
        ctx.blocks.push({
          id: ctx.makeId(),
          kind: 'meter',
          style,
          label: str(item['name']) || str(params['extensionTitle']),
          value: Math.min(max, Math.max(0, Number(item['current']) || 0)),
          max,
        });
      }
      return [];
    }
    default:
      // Unterseiten-Übersichten u. Ä. zeigt Weltwerk schon im Baum.
      return [];
  }
}

// ---------------------------------------------------------------- Seitenleiste

/** Reiner Text aus einem kleinen LegendKeeper-Dokument (Feldwerte). */
export function lkPlainText(raw: unknown): string {
  const lines: string[] = [];
  const walk = (n: unknown, line: string[]): void => {
    if (!isObj(n)) return;
    const t = str(n['type']);
    if (t === 'text') line.push(str(n['text']));
    else if (t === 'mention') line.push(str(isObj(n['attrs']) ? n['attrs']['text'] : ''));
    else if (t === 'hardBreak') line.push('\n');
    else if (t === 'paragraph' || t === 'heading' || t === 'listItem') {
      const own: string[] = [];
      for (const c of arr(n['content'])) walk(c, own);
      const s = own.join('').trim();
      if (s) lines.push(s);
      return;
    }
    for (const c of arr(n['content'])) walk(c, line);
  };
  const rest: string[] = [];
  walk(raw, rest);
  if (rest.join('').trim()) lines.push(rest.join('').trim());
  return lines.join('\n');
}

/** Feldname: LegendKeepers großgeschriebene Vorgaben („TEXT“) wirken zu laut. */
function fieldName(title: string): string {
  return title !== '' && title === title.toUpperCase() && /[A-ZÄÖÜ]/.test(title)
    ? title.charAt(0) + title.slice(1).toLowerCase()
    : title;
}

function pushRows(blocks: SidebarBlock[], rows: FieldRow[], makeId: () => string): void {
  if (!rows.length) return;
  const last = blocks[blocks.length - 1];
  if (last && last.kind === 'fields') last.rows.push(...rows);
  else blocks.push({ id: makeId(), kind: 'fields', rows });
}

function addProperty(blocks: SidebarBlock[], raw: unknown, ctx: Ctx & { names?: Map<string, string>; tags?: string[] }): void {
  if (!isObj(raw)) return;
  const type = str(raw['type']);
  const title = str(raw['title']);
  const data = isObj(raw['data']) ? raw['data'] : {};
  const row = (name: string, value: string): FieldRow => ({ id: ctx.makeId(), name: fieldName(name), value });
  switch (type) {
    case 'IMAGE': {
      const url = str(data['url']);
      if (url) blocks.push({ id: ctx.makeId(), kind: 'image', file: url, caption: '' });
      return;
    }
    case 'TEXT_FIELD': {
      const value = lkPlainText(data['fragment']);
      if (value) pushRows(blocks, [row(title, value)], ctx.makeId);
      return;
    }
    case 'KEY_VALUE':
      pushRows(blocks, arr(data['rows']).filter(isObj).map((r) => row(str(r['key']), lkPlainText(r['value'])))
        .filter((r) => r.name !== '' || r.value !== ''), ctx.makeId);
      return;
    case 'RESOURCE_LINK': {
      const names = arr(data['items']).filter(isObj).map((i) => ctx.names?.get(str(i['resourceId'])) ?? '').filter(Boolean);
      if (names.length) pushRows(blocks, [row(title, names.join(', '))], ctx.makeId);
      return;
    }
    case 'TAGS':
      if (ctx.tags?.length) pushRows(blocks, [row('Schlagwörter', ctx.tags.join(', '))], ctx.makeId);
      return;
    case 'SPOTIFY_SINGLE': {
      const url = str(data['url']);
      if (url) pushRows(blocks, [row(title, url)], ctx.makeId);
      return;
    }
    default:
      return;
  }
}

// ---------------------------------------------------------------- Seiten

/** Abstand der Reihenfolge-Zahlen, damit später dazwischen einsortiert werden kann. */
const ORDER_STEP = 1024;
const TEMPLATE_ROOT = 'templates';

export function convertLkExport(exp: LkExport, opts: { now: number; makeId: () => string }): ImportResult {
  const ids = new Set(exp.resources.map((r) => r.id));
  const names = new Map(exp.resources.map((r) => [r.id, r.name]));
  const skippedTabs: ImportReport['skippedTabs'] = [];

  // Reihenfolge je Elternseite nach LegendKeepers Position.
  const parentOf = (r: LkResource) => (r.parentId && ids.has(r.parentId) && r.parentId !== r.id ? r.parentId : null);
  const siblings = new Map<string | null, LkResource[]>();
  for (const r of exp.resources) {
    const key = parentOf(r);
    siblings.set(key, [...(siblings.get(key) ?? []), r]);
  }
  const order = new Map<string, number>();
  for (const list of siblings.values()) list.sort(byPos).forEach((r, i) => order.set(r.id, (i + 1) * ORDER_STEP));

  // LegendKeeper hängt Vorlagen an einen unsichtbaren Ordner „templates“.
  const byId = new Map(exp.resources.map((r) => [r.id, r]));
  const isTemplate = (r: LkResource): boolean => {
    const seen = new Set<string>();
    for (let cur: LkResource | undefined = r; cur && !seen.has(cur.id); cur = cur.parentId ? byId.get(cur.parentId) : undefined) {
      seen.add(cur.id);
      if (cur.parentId === TEMPLATE_ROOT) return true;
    }
    return false;
  };

  const pages = exp.resources.map((r): Page => {
    const ctx = { ids, names, tags: r.tags, blocks: [] as SidebarBlock[], makeId: opts.makeId };
    const docs = [...r.documents].sort((a, b) => (a.isFirst === b.isFirst ? byPos(a, b) : a.isFirst ? -1 : 1));
    const body: DocNode[] = [];
    const tabs: PageTab[] = [];
    let first = true;
    for (const d of docs) {
      if (d.type !== 'page') {
        const map = d.type === 'map' ? convertLkMap(d, ids, opts.makeId) : null;
        const timeline = d.type === 'time' ? convertLkTimeline(d, ids, opts.makeId) : null;
        if (map) tabs.push({ id: opts.makeId(), name: d.name || 'Karte', content: EMPTY_DOC, map });
        else if (timeline) tabs.push({ id: opts.makeId(), name: d.name || 'Zeitleiste', content: EMPTY_DOC, timeline });
        else if (d.type === 'map' || d.type === 'time' || d.type === 'board') skippedTabs.push({ page: r.name, tab: d.name, kind: d.type });
        continue;
      }
      const inner = isObj(d.content) ? blocksOf(d.content['content'], ctx) : [];
      if (first) {
        body.push(...(d.isHidden ? [{ type: 'secret', content: inner.length ? inner : [paragraph()] }] : inner));
        first = false;
        continue;
      }
      // Weitere Reiter einer Seite werden eigene Reiter; verborgene als Geheimnis.
      const tabBody: DocNode[] = d.isHidden ? [{ type: 'secret', content: inner.length ? inner : [paragraph()] }] : inner;
      tabs.push({ id: opts.makeId(), name: d.name || 'Reiter', content: tabBody.length ? { type: 'doc', content: tabBody } : EMPTY_DOC });
    }

    const blocks = ctx.blocks;
    for (const p of [...r.properties].sort(byPos)) addProperty(blocks, p, ctx);

    const page = newPage({
      id: r.id,
      parentId: parentOf(r),
      order: order.get(r.id) ?? ORDER_STEP,
      now: opts.now,
      title: r.name,
      icon: lkIcon(r.iconGlyph),
      isTemplate: isTemplate(r),
    });
    return {
      ...page,
      hidden: r.isHidden,
      content: body.length ? { type: 'doc', content: body } : EMPTY_DOC,
      tabs,
      banner: r.banner ? { file: r.banner.url, offsetY: Math.min(100, Math.max(0, r.banner.yPosition)) } : null,
      blocks,
    };
  });

  return {
    pages,
    report: { pages: pages.length, images: collectImageUrls(pages).length, skippedTabs },
  };
}

// ---------------------------------------------------------------- Karten

const numOr = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const HEX = /^#[0-9a-f]{6}$/i;

/** Ziel eines Verweises „lk://resources/<Seite>[/docs/<Reiter>]“, wenn es die Seite in der Sicherung gibt. */
function lkLinkTarget(uri: unknown, ids: ReadonlySet<string>): string | null {
  const m = typeof uri === 'string' ? /^lk:\/\/resources\/([^/]+)/.exec(uri) : null;
  return m?.[1] && ids.has(m[1]) ? m[1] : null;
}

/** Fassung der Karten-Umrechnung; ältere Übernahmen werden beim Nachholen berichtigt. */
export const LK_MAP_REV = 2;

const mapSize = (map: Json) => ({
  width: Math.abs(numOr(map['max_x'], 0) - numOr(map['min_x'], 0)),
  height: Math.abs(numOr(map['max_y'], 0) - numOr(map['min_y'], 0)),
});

/**
 * Bildpixel je Karteneinheit. LegendKeeper kachelt das Bild so, dass es auf der kleinsten
 * Zoomstufe in eine Kachel (256 Einheiten) passt: 2^n mit n = aufgerundet log2(längere Seite / 256).
 * Das gespeicherte „max_zoom“ ist dafür nicht verlässlich (an echten Karten nachgemessen).
 */
function lkFactor(map: Json): number {
  const { width, height } = mapSize(map);
  const longer = Math.max(width, height);
  return longer > 256 ? 2 ** Math.ceil(Math.log2(longer / 256)) : 1;
}

/**
 * Kartenreiter aus LegendKeeper. Dort liegen Punkte als [-y, x] in Karteneinheiten.
 * Ohne Kartenbild gibt es nichts zu übernehmen.
 */
export function convertLkMap(d: LkDocument, ids: ReadonlySet<string>, makeId: () => string): PageMap | null {
  if (!isObj(d.map) || typeof d.map['mapId'] !== 'string' || !/^https?:\/\//i.test(d.map['mapId'])) return null;
  const f = lkFactor(d.map);
  const { width, height } = mapSize(d.map);
  const point = (v: unknown): [number, number] | null =>
    Array.isArray(v) && typeof v[0] === 'number' && typeof v[1] === 'number' ? [v[1] * f, -v[0] * f] : null;
  const label = (v: unknown): LabelVisibility => (v === 'always' || v === 'never' ? v : 'hover');
  const color = (v: unknown): string => (typeof v === 'string' && HEX.test(v) ? v : DEFAULT_PIN_COLOR);
  // „visibilityRange“: sichtbarer Zoombereich als Anteile [von, bis].
  const zoom = (v: unknown): ZoomRange =>
    Array.isArray(v) && typeof v[0] === 'number' && typeof v[1] === 'number' && Number.isFinite(v[0]) && Number.isFinite(v[1])
      ? normalizeZoom([v[0], v[1]])
      : FULL_ZOOM;

  const pins: MapPin[] = [];
  const shapes: MapShape[] = [];
  for (const raw of isObj(d.content) ? arr(d.content['pins']) : []) {
    if (!isObj(raw)) continue;
    const pageId = lkLinkTarget(raw['uri'], ids);
    if (raw['type'] === 'path' || raw['type'] === 'region') {
      const points = arr(raw[raw['type'] === 'path' ? 'polyline' : 'polygon']).map(point).filter((p): p is [number, number] => p !== null);
      if (points.length < 2) continue;
      shapes.push({
        id: makeId(),
        kind: raw['type'],
        points,
        name: str(raw['name']),
        pageId,
        color: color(raw['color']),
        width: numOr(raw['strokeWidth'], 2),
        dashed: raw['strokeStyle'] === 'dashed' || raw['borderStyle'] === 'dashed',
        fill: numOr(raw['fillOpacity'], 0.3),
        label: label(raw['labelVisibility']),
        zoom: zoom(raw['visibilityRange']),
        groupId: null,
      });
      continue;
    }
    const at = point(raw['pos']);
    if (!at) continue;
    const shape = str(raw['iconShape']);
    pins.push({
      id: makeId(),
      x: at[0],
      y: at[1],
      name: str(raw['name']),
      pageId,
      sync: pageId !== null && raw['isSynced'] !== false,
      icon: lkIcon(str(raw['iconGlyph'], 'map-pin')),
      color: color(raw['iconColor']),
      shape: shape.startsWith('circle') ? 'circle' : shape.startsWith('shield') ? 'square' : 'pin',
      label: label(raw['labelVisibility']),
      note: '',
      zoom: zoom(raw['visibilityRange']),
      groupId: null,
      entrance: false,
      kind: null,
    });
  }

  const cal = isObj(d.presentation) && isObj(d.presentation['calibration']) ? d.presentation['calibration'] : null;
  const perUnit = cal ? numOr(cal['realUnitsPerMapUnit'], 0) : 0;
  return {
    file: d.map['mapId'],
    width,
    height,
    pins,
    shapes,
    labels: [],
    groups: [],
    scale: cal && perUnit > 0 ? { perPixel: perUnit / f, unit: str(cal['unit'], 'km') } : null,
    sourceId: d.id || null,
    sourceRev: LK_MAP_REV,
    party: null,
    partyPinId: null,
    links: [],
    plain: false,
    hiddenKinds: [],
  };
}

/**
 * Stammt das Projekt aus LegendKeeper und fehlen ihm die Karten noch? LegendKeeper-Seiten
 * tragen kurze Kennungen (acht Zeichen), eigene Seiten lange; übernommene Karten kennen ihre Herkunft.
 */
export function lacksLkMaps(pages: Page[]): boolean {
  const fromLk = pages.some((p) => /^[a-z0-9]{8}$/.test(p.id));
  if (!fromLk) return false;
  const sourced = pages.flatMap((p) => p.tabs).filter((t) => typeof t.map?.sourceId === 'string');
  return sourced.length === 0 || sourced.some((t) => (t.map?.sourceRev ?? 0) < LK_MAP_REV);
}

/**
 * Die erste Fassung rechnete mit 2^max_zoom. Alles, was noch genau dort liegt, wird auf die
 * richtige Stelle umgerechnet; was seither verschoben oder neu gesetzt wurde, bleibt, wo es ist.
 */
function repositionLkMap(map: PageMap, d: LkDocument): { map: PageMap; moved: boolean } {
  const done = { ...map, sourceRev: LK_MAP_REV };
  if (!isObj(d.map)) return { map: done, moved: false };
  const oldF = 2 ** numOr(d.map['max_zoom'], 0);
  const k = lkFactor(d.map) / oldF;
  if (k === 1) return { map: done, moved: false };
  const key = (x: number, y: number) => `${Math.round(x * 4)}:${Math.round(y * 4)}`;
  const old = new Set<string>();
  for (const raw of isObj(d.content) ? arr(d.content['pins']) : []) {
    if (!isObj(raw)) continue;
    const first = raw['type'] === 'path' ? arr(raw['polyline'])[0] : raw['type'] === 'region' ? arr(raw['polygon'])[0] : raw['pos'];
    if (Array.isArray(first) && typeof first[0] === 'number' && typeof first[1] === 'number') old.add(key(first[1] * oldF, -first[0] * oldF));
  }
  let moved = false;
  const pins = map.pins.map((p) => {
    if (!old.has(key(p.x, p.y))) return p;
    moved = true;
    return { ...p, x: p.x * k, y: p.y * k };
  });
  const shapes = map.shapes.map((s) => {
    const first = s.points[0];
    if (!first || !old.has(key(first[0], first[1]))) return s;
    moved = true;
    return { ...s, points: s.points.map(([x, y]): [number, number] => [x * k, y * k]) };
  });
  const cal = isObj(d.presentation) && isObj(d.presentation['calibration']) ? d.presentation['calibration'] : null;
  const perUnit = cal ? numOr(cal['realUnitsPerMapUnit'], 0) : 0;
  const scale = map.scale && perUnit > 0 && Math.abs(map.scale.perPixel - perUnit / oldF) < 1e-9 ? { ...map.scale, perPixel: perUnit / (oldF * k) } : map.scale;
  // Steht die Gruppe auf einem Pin, geht sie mit ihm mit – so bleibt sie darauf.
  const partyPin = map.party && map.partyPinId !== null ? pins.find((p) => p.id === map.partyPinId) : undefined;
  const party = partyPin && map.party ? { x: partyPin.x, y: partyPin.y } : map.party;
  return { map: { ...done, pins, shapes, scale, party }, moved };
}

export interface MapCatchUp {
  /** Geänderte Seiten (noch mit Netzadressen als Kartenbild). */
  pages: Page[];
  maps: number;
  pins: number;
  /** Schon übernommene Karten, deren Pins und Formen an die richtige Stelle gerückt werden. */
  fixed: number;
}

/**
 * Karten nachholen: hängt an schon übernommene Seiten die Kartenreiter aus der Sicherung an.
 * Karten, die schon da sind (gleiche Herkunft), und Seiten, die es nicht mehr gibt, bleiben unberührt.
 */
export function addLkMaps(current: Page[], exp: LkExport, opts: { now: number; makeId: () => string }): MapCatchUp {
  const byId = new Map(current.map((p) => [p.id, p]));
  const ids = new Set(current.filter((p) => p.deletedAt === null).map((p) => p.id));
  const changed: Page[] = [];
  let maps = 0;
  let pins = 0;
  let fixed = 0;
  for (const r of exp.resources) {
    let page = byId.get(r.id);
    if (!page) continue;
    // Ältere Übernahme berichtigen: was noch an der damals errechneten Stelle liegt, rückt an die richtige.
    const repaired = page.tabs.map((t) => {
      const d = t.map?.sourceId ? r.documents.find((x) => x.type === 'map' && x.id === t.map?.sourceId) : undefined;
      if (!t.map || !d || !isObj(d.map) || t.map.sourceRev >= LK_MAP_REV) return t;
      const next = repositionLkMap(t.map, d);
      if (next.moved) fixed++;
      return { ...t, map: next.map };
    });
    if (repaired.some((t, i) => t !== page?.tabs[i])) {
      page = { ...page, tabs: repaired, updatedAt: opts.now };
      byId.set(page.id, page);
    }
    const have = new Set(page.tabs.map((t) => t.map?.sourceId).filter((x): x is string => typeof x === 'string'));
    const added: PageTab[] = [];
    for (const d of [...r.documents].sort(byPos)) {
      if (d.type !== 'map' || (d.id && have.has(d.id))) continue;
      const map = convertLkMap(d, ids, opts.makeId);
      if (!map) continue;
      added.push({ id: opts.makeId(), name: d.name || 'Karte', content: EMPTY_DOC, map });
      maps++;
      pins += map.pins.length;
    }
    if (added.length) changed.push({ ...page, tabs: [...page.tabs, ...added], updatedAt: opts.now });
    else if (page !== current.find((p) => p.id === r.id)) changed.push(page);
  }
  return { pages: changed, maps, pins, fixed };
}

/** Netzadressen der Kartenbilder (ohne Doppelte). */
export function collectMapUrls(pages: Page[]): string[] {
  const urls = new Set<string>();
  for (const p of pages) for (const t of p.tabs) if (t.map?.file && /^https?:\/\//i.test(t.map.file)) urls.add(t.map.file);
  return [...urls];
}

/** Setzt heruntergeladene Kartenbilder ein; was nicht geladen werden konnte, bleibt als Karte ohne Bild (Pins bleiben). */
export function applyMapFiles(pages: Page[], files: ReadonlyMap<string, string>): Page[] {
  return pages.map((p) => ({
    ...p,
    tabs: p.tabs.map((t) => (t.map?.file && /^https?:\/\//i.test(t.map.file) ? { ...t, map: { ...t.map, file: files.get(t.map.file) ?? null } } : t)),
  }));
}

// ---------------------------------------------------------------- Bilder

const isUrl = (v: unknown): v is string => typeof v === 'string' && /^https?:\/\//i.test(v);

function walkImages(n: DocNode, f: (n: DocNode) => DocNode): DocNode {
  const self = n.type === 'image' ? f(n) : n;
  return self.content ? { ...self, content: self.content.map((c) => walkImages(c, f)) } : self;
}

/** Alle noch nicht heruntergeladenen Bildadressen (ohne Doppelte). */
export function collectImageUrls(pages: Page[]): string[] {
  const urls = new Set<string>();
  for (const p of pages) {
    if (p.banner && isUrl(p.banner.file)) urls.add(p.banner.file);
    for (const b of p.blocks) if (b.kind === 'image' && isUrl(b.file)) urls.add(b.file);
    for (const t of p.tabs) if (t.map && isUrl(t.map.file)) urls.add(t.map.file);
    for (const url of collectTimelineImageUrls([p])) urls.add(url);
    for (const doc of [p.content, ...p.tabs.map((t) => t.content)]) {
      walkImages(doc, (n) => {
        if (isUrl(n.attrs?.['file'])) urls.add(n.attrs['file']);
        return n;
      });
    }
  }
  return [...urls];
}

/** Ob eine Adresse zu LegendKeepers Bildablage gehört (nur diese wird heruntergeladen). */
export const isLkAsset = (url: string): boolean => LK_ASSET.test(url);

/**
 * Setzt heruntergeladene Dateinamen ein. Was nicht geladen werden konnte:
 * Bilder im Text zeigen weiter die Netzadresse, Banner und Seitenleisten-Bilder bleiben leer.
 */
export function applyImageFiles(pages: Page[], files: ReadonlyMap<string, string>): Page[] {
  return pages.map((p) => {
    const banner = p.banner && isUrl(p.banner.file)
      ? (files.has(p.banner.file) ? { ...p.banner, file: files.get(p.banner.file) ?? '' } : null)
      : p.banner;
    const blocks = p.blocks.map((b): SidebarBlock =>
      b.kind === 'image' && isUrl(b.file) ? { ...b, file: files.get(b.file) ?? null } : b);
    const swap = (n: DocNode): DocNode => {
      const url = n.attrs?.['file'];
      if (!isUrl(url)) return n;
      const file = files.get(url);
      return { ...n, attrs: { ...n.attrs, file: file ?? null, src: file ? null : url } };
    };
    const content = walkImages(p.content, swap);
    const tabs = p.tabs.map((t) => ({
      ...t,
      content: walkImages(t.content, swap),
      ...(t.map && isUrl(t.map.file) ? { map: { ...t.map, file: files.get(t.map.file) ?? null } } : {}),
      ...(t.timeline ? { timeline: timelineWithFiles(t.timeline, files) } : {}),
    }));
    return { ...p, banner, blocks, content, tabs };
  });
}

/** Bildadressen der Ereignisse auf Zeitleisten, die noch nicht heruntergeladen sind. */
export function collectTimelineImageUrls(pages: Page[]): string[] {
  const urls = new Set<string>();
  for (const p of pages) for (const t of p.tabs) for (const i of t.timeline?.items ?? []) if (i.image?.source === 'file' && isUrl(i.image.name)) urls.add(i.image.name);
  return [...urls];
}

/** Setzt heruntergeladene Bilder an Ereignissen ein; was nicht geladen werden konnte, verliert nur sein Bild. */
function timelineWithFiles(t: PageTimeline, files: ReadonlyMap<string, string>): PageTimeline {
  if (!t.items.some((i) => i.image?.source === 'file' && isUrl(i.image.name))) return t;
  return {
    ...t,
    items: t.items.map((i) => {
      if (i.image?.source !== 'file' || !isUrl(i.image.name)) return i;
      const file = files.get(i.image.name);
      return { ...i, image: file ? { ...i.image, name: file } : null };
    }),
  };
}

/** Nur die Ereignisbilder einsetzen (für „Zeitleisten nachholen“). */
export function applyTimelineImageFiles(pages: Page[], files: ReadonlyMap<string, string>): Page[] {
  return pages.map((p) => (p.tabs.some((t) => t.timeline) ? { ...p, tabs: p.tabs.map((t) => (t.timeline ? { ...t, timeline: timelineWithFiles(t.timeline, files) } : t)) } : p));
}

/** Entpackt eine .lk-Datei (gzip) zu JSON. Ungepacktes JSON geht auch. */
export async function readLkFile(data: Uint8Array<ArrayBuffer>): Promise<unknown> {
  const gz = data[0] === 0x1f && data[1] === 0x8b;
  let text: string;
  if (gz) {
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
    text = await new Response(stream).text();
  } else {
    text = new TextDecoder().decode(data);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error('Die Datei lässt sich nicht lesen. Ist es eine LegendKeeper-Sicherung (.lk)?');
  }
}

// ---------------------------------------------------------------- Reiter nachholen

/** Text einer Überschrift (ohne Auszeichnung). */
function plainText(n: DocNode): string {
  if (n.type === 'text') return n.text ?? '';
  return (n.content ?? []).map(plainText).join('');
}

/** Ist der Knoten die Abschnitts-Überschrift, die die erste Fassung der Übernahme für einen Reiter angelegt hat? */
function sectionHeading(n: DocNode, name: string): 'plain' | 'secret' | null {
  const isHead = (h: DocNode | undefined) => h?.type === 'heading' && Number(h.attrs?.['level']) === 1 && plainText(h).trim() === name.trim();
  if (isHead(n)) return 'plain';
  if (n.type === 'secret' && isHead(n.content?.[0])) return 'secret';
  return null;
}

export interface TabRepair {
  /** Nur die geänderten Seiten. */
  pages: Page[];
  tabs: number;
}

/**
 * Die erste Fassung der Übernahme hängte weitere LegendKeeper-Reiter als Abschnitte
 * („# Reitername“ + Text) an die Hauptseite. Mit der Sicherung lassen sie sich wieder
 * in Reiter aufteilen – auch wenn seitdem darin geschrieben wurde. Seiten, auf denen die
 * Abschnitte nicht mehr sauber zu finden sind oder die schon Textreiter haben, bleiben unberührt.
 * Kartenreiter (etwa aus „Karten nachholen“) zählen nicht: sie bleiben und stehen danach in der
 * Reihenfolge wie in LegendKeeper zwischen den Textreitern; eigene Karten kommen ans Ende.
 */
export function repairLkTabs(current: Page[], exp: LkExport, opts: { now: number; makeId: () => string }): TabRepair {
  const byId = new Map(current.map((p) => [p.id, p]));
  const changed: Page[] = [];
  let count = 0;
  for (const r of exp.resources) {
    const page = byId.get(r.id);
    if (!page || page.tabs.some((t) => !t.map && !t.timeline)) continue;
    const ordered = [...r.documents].sort((a, b) => (a.isFirst === b.isFirst ? byPos(a, b) : a.isFirst ? -1 : 1));
    const docs = ordered.filter((d) => d.type === 'page');
    const extra = docs.slice(1);
    if (extra.length === 0) continue;
    const body = page.content.content ?? [];
    let end = body.length;
    const tabs: PageTab[] = [];
    const tabOf = new Map<LkDocument, PageTab>();
    let ok = true;
    for (let k = extra.length - 1; k >= 0; k--) {
      const name = (extra[k] as LkDocument).name || 'Abschnitt';
      let at = -1;
      let kind: 'plain' | 'secret' | null = null;
      for (let i = end - 1; i >= 0; i--) {
        kind = sectionHeading(body[i] as DocNode, name);
        if (kind) {
          at = i;
          break;
        }
      }
      if (at < 0 || !kind) {
        ok = false;
        break;
      }
      const head = body[at] as DocNode;
      const inner: DocNode[] =
        kind === 'secret'
          ? [...((head.content ?? []).length > 1 ? [{ type: 'secret', content: (head.content ?? []).slice(1) }] : []), ...body.slice(at + 1, end)]
          : body.slice(at + 1, end);
      const tab: PageTab = { id: opts.makeId(), name: (extra[k] as LkDocument).name || 'Reiter', content: inner.length ? { type: 'doc', content: inner } : EMPTY_DOC };
      tabs.unshift(tab);
      tabOf.set(extra[k] as LkDocument, tab);
      end = at;
    }
    if (!ok) continue;
    const rest = body.slice(0, end);
    // Reihenfolge wie in LegendKeeper: Text- und Kartenreiter nach ihrer Stelle dort.
    const merged: PageTab[] = [];
    for (const d of ordered) {
      const text = tabOf.get(d);
      if (text) merged.push(text);
      else if (d.type === 'map') merged.push(...page.tabs.filter((t) => t.map?.sourceId === d.id && !merged.includes(t)));
      else if (d.type === 'time') merged.push(...page.tabs.filter((t) => t.timeline?.sourceId === d.id && !merged.includes(t)));
    }
    merged.push(...page.tabs.filter((t) => !merged.includes(t)));
    changed.push({ ...page, content: rest.length ? { type: 'doc', content: rest } : EMPTY_DOC, tabs: merged, updatedAt: opts.now });
    count += tabs.length;
  }
  return { pages: changed, tabs: count };
}

// ---------------------------------------------------------------- Zeitleisten

/**
 * Zeitleistenreiter aus LegendKeeper. Dort zählt die Zeit in Minuten seit Beginn des Jahres 1 – wie die Weltzeit
 * in Weltwerk; die Zahlen kommen deshalb unverändert an. Spuren behalten ihre Kennung und Größe, Ereignisse ihre
 * Herkunft, ihr Symbol, ihre Genauigkeit, Deckkraft und ihr Bild (als Netzadresse, bis es heruntergeladen ist).
 * Ohne lesbare Daten: null.
 */
export function convertLkTimeline(d: LkDocument, ids: ReadonlySet<string>, makeId: () => string): PageTimeline | null {
  const data = d.timeline;
  if (!data) return null;
  const lanes: TimelineLane[] = [];
  const laneIds = new Set<string>();
  const rawLanes = arr(data['lanes']).filter(isObj).map((l, i) => ({ l, pos: str(l['rank'], String(i).padStart(6, '0')) })).sort(byPos);
  for (const { l } of rawLanes) {
    const id = str(l['id']);
    if (id === '' || laneIds.has(id)) continue;
    laneIds.add(id);
    lanes.push(newLane(id, str(l['name']), l['size'] === 'lg' || l['size'] === 'large' ? 'large' : 'small'));
  }
  if (lanes.length === 0) {
    const id = makeId();
    laneIds.add(id);
    lanes.push(newLane(id));
  }
  const items: TimelineItem[] = [];
  for (const e of arr(data['events'])) {
    const item = lkTimelineItem(e, ids, laneIds, makeId);
    if (item) items.push(item);
  }
  return { ...EMPTY_TIMELINE, lanes, items, sourceId: d.id || null, lkFieldsFilled: true };
}

function lkTimelineItem(e: unknown, ids: ReadonlySet<string>, laneIds: ReadonlySet<string>, makeId: () => string): TimelineItem | null {
  if (!isObj(e)) return null;
  const start = typeof e['start'] === 'number' && Number.isFinite(e['start']) ? e['start'] : null;
  if (start === null) return null;
  const end = typeof e['end'] === 'number' && Number.isFinite(e['end']) && e['end'] > start ? e['end'] : null;
  const lane = str(e['laneId']);
  const color = str(e['color']);
  const era = str(e['type']) === 'era';
  const imageUrl = str(e['imageUrl']);
  return cleanItem({
    id: makeId(),
    title: str(e['name']).trim(),
    start,
    end,
    laneId: laneIds.has(lane) ? lane : null,
    color: HEX.test(color) ? color.toLowerCase() : DEFAULT_TIMELINE_COLOR,
    pageId: lkLinkTarget(e['sourceUri'], ids) ?? lkLinkTarget(e['uri'], ids),
    note: '',
    era,
    sourceId: str(e['id']) || null,
    icon: lkEventIcon(str(e['iconGlyph']), era),
    precision: lkPrecision(e['detail']),
    opacity: e['opacity'] === undefined ? DEFAULT_OPACITY : cleanOpacity(e['opacity']),
    image: isUrl(imageUrl) ? { source: 'file', name: imageUrl, fit: str(e['imageFit']) === 'tile' ? 'tile' : 'cover' } : null,
  });
}

/**
 * Felder, die ältere Übernahmen noch nicht kannten (Symbol, Genauigkeit, Deckkraft, Bild, Größe der Spur), aus der
 * Sicherung ergänzen – aber nur, wo noch die Vorgabe steht. Was selbst gewählt wurde, bleibt.
 */
function fillLkFields(have: TimelineItem, fresh: TimelineItem): TimelineItem {
  const defaultIcon = have.era ? DEFAULT_ERA_ICON : DEFAULT_ITEM_ICON;
  return {
    ...have,
    icon: have.icon === defaultIcon ? fresh.icon : have.icon,
    precision: have.precision === 'day' ? fresh.precision : have.precision,
    opacity: have.opacity === DEFAULT_OPACITY ? fresh.opacity : have.opacity,
    image: have.image ?? fresh.image,
  };
}

const sameItem = (a: TimelineItem, b: TimelineItem) => a.icon === b.icon && a.precision === b.precision && a.opacity === b.opacity && JSON.stringify(a.image) === JSON.stringify(b.image);

/** Stammt das Projekt aus LegendKeeper und hat noch keine übernommene Zeitleiste? */
export function lacksLkTimelines(pages: Page[]): boolean {
  if (!pages.some((p) => /^[a-z0-9]{8}$/.test(p.id))) return false;
  return !pages.some((p) => p.tabs.some((t) => typeof t.timeline?.sourceId === 'string'));
}

export interface TimelineCatchUp {
  /** Geänderte Seiten. */
  pages: Page[];
  /** Neue Zeitleistenreiter. */
  timelines: number;
  /** Neue Ereignisse (auf neuen und schon vorhandenen Zeitleisten). */
  events: number;
  /** Schon vorhandene Ereignisse, die Symbol, Genauigkeit, Deckkraft oder Bild aus der Sicherung bekamen. */
  filled: number;
}

/**
 * Zeitleisten nachholen: hängt an schon übernommene Seiten die Zeitleisten aus der Sicherung an. Ist eine
 * Zeitleiste schon da (gleiche Herkunft), kommen nur Ereignisse und Spuren dazu, die ihr fehlen – was dort steht,
 * auch selbst Geändertes, bleibt unberührt. Ein zweiter Lauf mit derselben Sicherung ändert nichts.
 */
export function addLkTimelines(current: Page[], exp: LkExport, opts: { now: number; makeId: () => string }): TimelineCatchUp {
  const byId = new Map(current.map((p) => [p.id, p]));
  const ids = new Set(current.filter((p) => p.deletedAt === null).map((p) => p.id));
  const changed: Page[] = [];
  let timelines = 0;
  let events = 0;
  let filledEvents = 0;
  for (const r of exp.resources) {
    const page = byId.get(r.id);
    if (!page) continue;
    let tabs = page.tabs;
    let touched = false;
    for (const d of [...r.documents].sort(byPos)) {
      if (d.type !== 'time') continue;
      const fresh = convertLkTimeline(d, ids, opts.makeId);
      if (!fresh) continue;
      const at = d.id ? tabs.findIndex((t) => t.timeline?.sourceId === d.id) : -1;
      if (at < 0) {
        tabs = [...tabs, { id: opts.makeId(), name: d.name || 'Zeitleiste', content: EMPTY_DOC, timeline: fresh }];
        timelines++;
        events += fresh.items.length;
        touched = true;
        continue;
      }
      const tab = tabs[at];
      const have = tab?.timeline;
      if (!tab || !have) continue;
      const knownItems = new Set(have.items.map((i) => i.sourceId).filter((x): x is string => x !== null));
      const knownLanes = new Set(have.lanes.map((l) => l.id));
      const newLanes = fresh.lanes.filter((l) => !knownLanes.has(l.id) && fresh.items.some((i) => i.laneId === l.id && i.sourceId !== null && !knownItems.has(i.sourceId)));
      const newItems = fresh.items.filter((i) => i.sourceId !== null && !knownItems.has(i.sourceId));
      // Schon vorhandene Ereignisse bekommen nur die neuen Felder, wo noch die Vorgabe steht.
      // Das geschieht nur ein einziges Mal je Zeitleiste (Kennzeichen lkFieldsFilled): danach bleibt alles, was hier
      // geändert wurde – auch „Kein Bild“ oder ein Bild, das sich nicht laden ließ.
      const freshBySource = new Map(fresh.items.filter((i) => i.sourceId !== null).map((i) => [i.sourceId, i]));
      const filled = have.lkFieldsFilled
        ? have.items
        : have.items.map((i) => {
            const f = i.sourceId !== null ? freshBySource.get(i.sourceId) : undefined;
            return f ? fillLkFields(i, f) : i;
          });
      const freshLanes = new Map(fresh.lanes.map((l) => [l.id, l]));
      const sizedLanes = have.lkFieldsFilled ? have.lanes : have.lanes.map((l) => (l.size === 'small' && freshLanes.get(l.id)?.size === 'large' ? { ...l, size: 'large' as const } : l));
      const fieldsChanged = filled.some((i, n) => !sameItem(i, have.items[n] as TimelineItem)) || sizedLanes.some((l, n) => l !== have.lanes[n]);
      if (newItems.length === 0 && newLanes.length === 0 && !fieldsChanged) continue;
      const lanesAfter = new Set([...knownLanes, ...newLanes.map((l) => l.id)]);
      const timeline: PageTimeline = {
        ...have,
        lkFieldsFilled: true,
        lanes: [...sizedLanes, ...newLanes],
        items: [...filled, ...newItems.map((i) => (i.laneId !== null && !lanesAfter.has(i.laneId) ? { ...i, laneId: null } : i))],
      };
      tabs = tabs.map((t, i) => (i === at ? { ...t, timeline } : t));
      events += newItems.length;
      if (fieldsChanged) filledEvents += filled.filter((i, n) => !sameItem(i, have.items[n] as TimelineItem)).length;
      touched = true;
    }
    if (touched) changed.push({ ...page, tabs, updatedAt: opts.now });
  }
  return { pages: changed, timelines, events, filled: filledEvents };
}

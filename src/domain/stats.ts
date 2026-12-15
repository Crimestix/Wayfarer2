/**
 * Baustein „Werte“: Zahlen, Texte und Vorräte (wie Trefferpunkte) einer Seite – für Wesen, Personen, Spielerfiguren,
 * Gegenstände oder Zauber gleich. Welche Felder es gibt, legt der Spielleiter fest: ein Werte-Block mit `define` ist
 * ein **Feldsatz**; andere Werte-Blöcke binden sich daran (`def`) und übernehmen seine Felder. Ohne Bindung hat ein
 * Block eigene Felder. Weltwerk bringt keine Felder mit.
 *
 * Werte hängen an der Kennung eines Feldes, nicht am Namen: Umbenennen behält jeden Wert. Was nicht mehr zu einem
 * Feld gehört, bleibt gespeichert („Nicht mehr im Feldsatz“) – nur ein ausdrückliches „Entfernen“ löscht es.
 */
import { blockSources, type BlockData } from './blocks';
import { displayTitle, type IdMaker } from './pages';
import type { Ref } from './rooms';
import { normalize } from './search';
import type { DocNode, Page } from './types';

/** Zahl, Text oder Vorrat (aktuell / höchstens, z. B. Trefferpunkte). */
export type StatType = 'number' | 'text' | 'pool';

export const STAT_TYPE_NAMES: Record<StatType, string> = { number: 'Zahl', text: 'Text', pool: 'Vorrat' };

export interface StatField {
  id: string;
  name: string;
  type: StatType;
  /** Untergrenze: bei Zahlen nur ein Hinweis, bei Vorräten der Boden (sonst 0). */
  min?: number;
  /** Obergrenze: bei Zahlen nur ein Hinweis, bei Vorräten das Höchste, solange die Seite nichts Eigenes hat. */
  max?: number;
  /** Zählt als Lebenspunkte (Gruppe am Tisch, Begegnung). false = ausdrücklich nicht, auch wenn der Name passt. */
  life?: boolean;
  /** Vorgabe für Seiten ohne eigenen Wert. */
  dflt?: string | number;
}

export type Pool = { cur: number; max: number };
export type StatValue = string | number | Pool;

export interface Stats {
  title: string;
  /** Feldsatz: andere Werte-Blöcke übernehmen diese Felder. */
  define?: true;
  /** Der Feldsatz, an den dieser Block gebunden ist; null = eigene Felder. */
  def: Ref | null;
  /** Eigene Felder – oder bei Bindung der zuletzt bekannte Stand des Feldsatzes (falls er verschwindet). */
  fields: StatField[];
  /** Werte nach Kennung des Feldes. */
  values: Record<string, StatValue>;
  /** Namen von Werten, deren Feld es nicht mehr gibt (zum Anzeigen unter „Nicht mehr im Feldsatz“). */
  gone?: Record<string, string>;
}

/** Ein Feldsatz in der Kampagne. */
export interface FieldSet {
  ref: Ref;
  /** Titel des Blocks (leer = „Werte“). */
  title: string;
  pageTitle: string;
  inRules: boolean;
  fields: StatField[];
}

/** Namen, an denen Lebenspunkte erkannt werden (wie bisher beim Meter am Tisch). */
export const LIFE_NAME = /^(tp|hp|lp|leben|lebenspunkte|trefferpunkte)$/i;

// ---------------------------------------------------------------- Laden

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isPool = (x: unknown): x is Pool => typeof x === 'object' && x !== null && isNum((x as Pool).cur) && isNum((x as Pool).max);
const isRef = (x: unknown): x is Ref =>
  typeof x === 'object' && x !== null && typeof (x as Ref).page === 'string' && (x as Ref).page !== '' && typeof (x as Ref).key === 'string' && (x as Ref).key !== '';

function reviveField(raw: unknown): StatField | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r['id'] !== 'string' || r['id'] === '') return null;
  const type: StatType = r['type'] === 'text' || r['type'] === 'pool' ? r['type'] : 'number';
  const f: StatField = { id: r['id'], name: typeof r['name'] === 'string' ? r['name'] : '', type };
  if (isNum(r['min'])) f.min = r['min'];
  if (isNum(r['max'])) f.max = r['max'];
  if (typeof r['life'] === 'boolean') f.life = r['life'];
  if (typeof r['dflt'] === 'string' || isNum(r['dflt'])) f.dflt = r['dflt'];
  return f;
}

/** Werte-Daten aus der Datei oder der Zwischenablage: Fehlendes und Falsches wird ergänzt, nichts Brauchbares fällt weg. */
export function reviveStats(raw: unknown): Stats {
  const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const seen = new Set<string>();
  const fields = (Array.isArray(r['fields']) ? r['fields'] : []).flatMap((x) => {
    const f = reviveField(x);
    if (!f || seen.has(f.id)) return [];
    seen.add(f.id);
    return [f];
  });
  const values: Record<string, StatValue> = {};
  if (typeof r['values'] === 'object' && r['values'] !== null) {
    for (const [k, v] of Object.entries(r['values'] as Record<string, unknown>)) {
      if (typeof v === 'string' || isNum(v)) values[k] = v;
      else if (isPool(v)) values[k] = { cur: v.cur, max: v.max };
    }
  }
  const stats: Stats = { title: typeof r['title'] === 'string' ? r['title'] : '', def: isRef(r['def']) ? { page: r['def'].page, key: r['def'].key } : null, fields, values };
  if (r['define'] === true) {
    stats.define = true;
    stats.def = null;
  }
  if (typeof r['gone'] === 'object' && r['gone'] !== null) {
    const gone: Record<string, string> = {};
    for (const [k, v] of Object.entries(r['gone'] as Record<string, unknown>)) if (typeof v === 'string') gone[k] = v;
    if (Object.keys(gone).length) stats.gone = gone;
  }
  return stats;
}

// ---------------------------------------------------------------- Feldsätze

/**
 * Der Feldsatz, dem neue oder ungebundene Werte-Blöcke folgen: der einzige – oder bei mehreren der einzige im
 * Regelwerk. Sonst keiner (dann wählt der Spielleiter selbst).
 */
export function soleFieldSet(sets: readonly FieldSet[]): FieldSet | null {
  if (sets.length === 1) return sets[0] ?? null;
  const rules = sets.filter((s) => s.inRules);
  return rules.length === 1 ? (rules[0] ?? null) : null;
}

/**
 * Ein neuer Werte-Block. Auf einer Seite im Regelwerk ist er ein Feldsatz, solange es dort noch keinen gibt; sonst
 * folgt er dem Feldsatz aus `soleFieldSet`, wenn es einen gibt.
 */
export function emptyStats(sets: readonly FieldSet[], inRules: boolean): Stats {
  if (inRules && !sets.some((s) => s.inRules)) return { title: '', define: true, def: null, fields: [], values: {} };
  const only = soleFieldSet(sets);
  return only ? { title: '', def: { ...only.ref }, fields: only.fields.map((f) => ({ ...f })), values: {} } : { title: '', def: null, fields: [], values: {} };
}

const statsOf = (b: BlockData): Stats | null => (b.kind === 'stats' ? b.stats : null);

/** Alle Feldsätze auf Seiten außerhalb des Papierkorbs: Regelwerk zuerst, dann nach Titel. */
export function findFieldSets(pages: Iterable<Page>): FieldSet[] {
  const sets: FieldSet[] = [];
  for (const p of pages) {
    if (p.deletedAt !== null) continue;
    for (const b of blockSources(p)) {
      const s = statsOf(b);
      if (s?.define) sets.push({ ref: { page: p.id, key: b.id }, title: s.title, pageTitle: displayTitle(p), inRules: p.area === 'rules', fields: s.fields });
    }
  }
  const name = (s: FieldSet) => s.title.trim() || s.pageTitle;
  return sets.sort((a, b) => Number(b.inRules) - Number(a.inRules) || name(a).localeCompare(name(b), 'de'));
}

/** Anzeigename eines Feldsatzes: Titel des Blocks, sonst der Seite. */
export function fieldSetName(s: Pick<FieldSet, 'title' | 'pageTitle'>): string {
  return s.title.trim() || s.pageTitle;
}

const sameRef = (a: Ref, b: Ref) => a.page === b.page && a.key === b.key;

/**
 * Der Feldsatz, dem dieser Block folgt: seine Bindung, wenn sie sich findet. Ohne Bindung und ohne eigene Felder folgt
 * er dem Feldsatz aus `soleFieldSet` (ältere Blöcke). Ein Feldsatz folgt keinem anderen.
 */
export function boundDef(stats: Stats, sets: readonly FieldSet[]): FieldSet | null {
  if (stats.define) return null;
  if (stats.def) {
    const ref = stats.def;
    return sets.find((s) => sameRef(s.ref, ref)) ?? null;
  }
  return stats.fields.length === 0 ? soleFieldSet(sets) : null;
}

/** Ist der Block gebunden, sein Feldsatz aber nicht (mehr) zu finden? */
export function defMissing(stats: Stats, sets: readonly FieldSet[]): boolean {
  return !stats.define && stats.def !== null && boundDef(stats, sets) === null;
}

/** Die Felder, die der Block zeigt: die des Feldsatzes, sonst der gespeicherte Stand bzw. die eigenen. */
export function fieldsOf(stats: Stats, def: FieldSet | null): StatField[] {
  return def ? def.fields : stats.fields;
}

/** Werte ohne Feld – sie bleiben, bis man sie ausdrücklich entfernt. */
export function orphanValues(stats: Stats, fields: readonly StatField[]): { id: string; name: string; value: StatValue }[] {
  const ids = new Set(fields.map((f) => f.id));
  return Object.entries(stats.values)
    .filter(([id]) => !ids.has(id))
    .map(([id, value]) => ({ id, name: stats.gone?.[id] ?? stats.fields.find((f) => f.id === id)?.name ?? '', value }));
}

export function removeOrphan(stats: Stats, id: string): Stats {
  const values = { ...stats.values };
  delete values[id];
  const next: Stats = { ...stats, values };
  if (stats.gone && id in stats.gone) {
    const gone = { ...stats.gone };
    delete gone[id];
    if (Object.keys(gone).length) next.gone = gone;
    else delete next.gone;
  }
  return next;
}

/**
 * Bindung und gespeicherten Stand auf den Feldsatz bringen. Werte von Feldern, die der Feldsatz nicht mehr hat,
 * behalten ihren Namen unter `gone`.
 */
function withDef(stats: Stats, def: FieldSet | null): Stats {
  if (!def || stats.define) return stats;
  const ids = new Set(def.fields.map((f) => f.id));
  const gone = { ...stats.gone };
  for (const f of stats.fields) if (!ids.has(f.id) && f.id in stats.values && f.name.trim()) gone[f.id] = f.name;
  const next: Stats = { ...stats, def: { ...def.ref }, fields: def.fields.map((f) => ({ ...f })) };
  if (Object.keys(gone).length) next.gone = gone;
  return next;
}

// ---------------------------------------------------------------- Werte

/** Text einer Zahl wie „12“, „-3“, „+2“ oder „1,5“ – sonst null. */
export function parseNumber(raw: string): number | null {
  const t = raw.trim().replace(/−/g, '-').replace(',', '.');
  if (!/^[+-]?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Boden und Höchstes eines Vorrats. */
export function poolBounds(field: StatField): { min: number; max: number | null } {
  return { min: field.min ?? 0, max: field.max ?? null };
}

/** Ein Vorrat in seinen Grenzen: höchstens ≥ Boden, aktuell zwischen Boden und höchstens. */
export function clampPool(field: StatField, p: Pool): Pool {
  const min = field.min ?? 0;
  const max = Math.max(min, p.max);
  return { cur: Math.min(max, Math.max(min, p.cur)), max };
}

/** Die Vorgabe eines Feldes als Wert (für Seiten ohne eigenen). */
export function defaultValue(field: StatField): StatValue | undefined {
  if (field.type === 'pool') {
    const d = typeof field.dflt === 'number' ? field.dflt : typeof field.dflt === 'string' ? parseNumber(field.dflt) : null;
    const max = d ?? field.max;
    return max === undefined ? undefined : { cur: max, max };
  }
  return field.dflt;
}

/** Der Wert eines Feldes – der eigene, sonst die Vorgabe. */
export function valueOf(stats: Stats, field: StatField): StatValue | undefined {
  return stats.values[field.id] ?? defaultValue(field);
}

/** Ein Wert als Text („12 / 20“ bei Vorräten). */
export function valueText(v: StatValue | undefined): string {
  if (v === undefined) return '';
  if (typeof v === 'object') return `${v.cur} / ${v.max}`;
  return String(v);
}

/**
 * Eingabe in einen Vorrat: „12/20“ setzt beides; eine Zahl in einen noch leeren Vorrat setzt aktuell und höchstens
 * (Werte eintragen); sonst gilt sie wie bei `parseAdjust` für den aktuellen Stand. null = unbrauchbar.
 */
export function poolInput(field: StatField, current: Pool | undefined, input: string): Pool | null {
  const both = /^\s*([-+−]?\d+)\s*\/\s*(\d+)\s*$/.exec(input);
  if (both) return clampPool(field, { cur: Number(both[1]!.replace('−', '-')), max: Number(both[2]) });
  if (!current) {
    const n = parseAdjust(input, 0);
    if (n === null || /^\s*[-+−]/.test(input)) return null;
    return clampPool(field, { cur: n, max: n });
  }
  const n = parseAdjust(input, current.cur);
  return n === null ? null : clampPool(field, { cur: n, max: current.max });
}

/**
 * Einen Wert setzen. Zahl: was sich lesen lässt, wird Zahl, sonst bleibt der Text (nie abgelehnt); leer löscht den
 * eigenen Wert. Vorrat: in seinen Grenzen. Text: wie eingegeben. Mit Feldsatz werden Bindung und Stand aufgefrischt.
 */
export function setStatValue(stats: Stats, field: StatField, raw: string | Pool, def: FieldSet | null): Stats {
  const values = { ...stats.values };
  if (field.type === 'pool') {
    const p = typeof raw === 'string' ? poolInput(field, isPool(values[field.id]) ? (values[field.id] as Pool) : undefined, raw) : clampPool(field, raw);
    if (p) values[field.id] = p;
    else if (typeof raw === 'string' && raw.trim() === '') delete values[field.id];
    else return withDef(stats, def);
  } else {
    const text = typeof raw === 'string' ? raw : String(raw.cur);
    if (text.trim() === '') delete values[field.id];
    else if (field.type === 'number') values[field.id] = parseNumber(text) ?? text;
    else values[field.id] = text;
  }
  return withDef({ ...stats, values }, def);
}

/** Hinweis, wenn eine Zahl außerhalb der Grenzen liegt („außerhalb 1–30“) – sie bleibt trotzdem stehen. */
export function outOfRange(field: StatField, n: StatValue | undefined): string | null {
  if (typeof n !== 'number' || field.type !== 'number') return null;
  const { min, max } = field;
  if ((min === undefined || n >= min) && (max === undefined || n <= max)) return null;
  if (min !== undefined && max !== undefined) return `außerhalb ${min}–${max}`;
  return min !== undefined ? `unter ${min}` : `über ${max}`;
}

/**
 * Eingabe für eine Änderung: „-7“ (auch „−7“) zieht ab, „+3“ zählt dazu, „12“ oder „=12“ setzt. Sonst null.
 */
export function parseAdjust(input: string, cur: number): number | null {
  const t = input.trim().replace(/−/g, '-').replace(',', '.');
  const rel = /^([+-])\s*(\d+(?:\.\d+)?)$/.exec(t);
  if (rel) return rel[1] === '-' ? cur - Number(rel[2]) : cur + Number(rel[2]);
  const abs = /^=?\s*(-?\d+(?:\.\d+)?)$/.exec(t);
  return abs ? Number(abs[1]) : null;
}

// ---------------------------------------------------------------- Felder bearbeiten

export function addField(stats: Stats, field: Omit<StatField, 'id'>, mkId: IdMaker): Stats {
  return { ...stats, fields: [...stats.fields, { ...field, id: mkId() }] };
}

export function editField(stats: Stats, id: string, change: Partial<Omit<StatField, 'id'>>): Stats {
  return {
    ...stats,
    fields: stats.fields.map((f) => {
      if (f.id !== id) return f;
      const next: StatField = { ...f, ...change };
      // undefined heißt: Angabe entfernen.
      for (const k of ['min', 'max', 'life', 'dflt'] as const) if (next[k] === undefined) delete next[k];
      return next;
    }),
  };
}

/** „Zählt als Lebenspunkte“ an oder aus – an zählt nur ein Feld, bei den anderen fällt die Angabe weg. */
export function setLifeField(stats: Stats, id: string, on: boolean): Stats {
  let next = stats;
  if (on) for (const x of stats.fields) if (x.life === true && x.id !== id) next = editField(next, x.id, { life: undefined });
  return editField(next, id, { life: on });
}

/** Eingabe einer Vorgabe: leer = keine, bei Zahl und Vorrat eine Zahl, wenn sie sich lesen lässt, sonst der Text. */
export function parseDefault(type: StatType, raw: string): string | number | undefined {
  const t = raw.trim();
  if (t === '') return undefined;
  if (type === 'text') return raw;
  return parseNumber(t) ?? t;
}

/** Eingabe einer Grenze (Min/Max): eine Zahl, sonst keine Grenze. */
export function parseBound(raw: string): number | undefined {
  return parseNumber(raw) ?? undefined;
}

/** Ein neues Feld aus den Eingaben „Name, Art, Min, Max“ – null ohne Namen. Grenzen nur bei Zahl und Vorrat. */
export function newFieldFrom(name: string, type: StatType, min: string, max: string): Omit<StatField, 'id'> | null {
  if (name.trim() === '') return null;
  const f: Omit<StatField, 'id'> = { name: name.trim(), type };
  if (type === 'text') return f;
  const lo = parseBound(min);
  const hi = parseBound(max);
  if (lo !== undefined) f.min = lo;
  if (hi !== undefined) f.max = hi;
  return f;
}

/** Feld entfernen – sein Wert bleibt (unter „Nicht mehr im Feldsatz“). */
export function removeField(stats: Stats, id: string): Stats {
  const f = stats.fields.find((x) => x.id === id);
  if (!f) return stats;
  const next: Stats = { ...stats, fields: stats.fields.filter((x) => x.id !== id) };
  if (id in stats.values) next.gone = { ...stats.gone, [id]: f.name };
  return next;
}

export function moveField(stats: Stats, id: string, dir: -1 | 1): Stats {
  const i = stats.fields.findIndex((f) => f.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= stats.fields.length) return stats;
  const fields = [...stats.fields];
  [fields[i], fields[j]] = [fields[j]!, fields[i]!];
  return { ...stats, fields };
}

/**
 * An einen Feldsatz binden. Eigene Felder mit gleichem Namen geben ihren Wert an das Feld des Feldsatzes weiter; alle
 * anderen Werte bleiben erhalten.
 */
export function bindTo(stats: Stats, set: FieldSet): Stats {
  const values = { ...stats.values };
  const setIds = new Set(set.fields.map((f) => f.id));
  for (const own of stats.fields) {
    if (setIds.has(own.id) || !(own.id in values)) continue;
    const target = set.fields.find((f) => normalize(f.name.trim()) === normalize(own.name.trim()) && own.name.trim() !== '');
    if (!target || target.id in values) continue;
    const v = values[own.id]!;
    // Der Wert muss zur Art des Feldes passen: aus einer Zahl wird ein voller Vorrat, aus einem Vorrat sein Stand.
    values[target.id] = target.type === 'pool' ? (isPool(v) ? v : typeof v === 'number' ? { cur: v, max: v } : v) : isPool(v) ? v.cur : v;
    delete values[own.id];
  }
  const next: Stats = { ...stats, values };
  delete next.define;
  return withDef({ ...next, def: { ...set.ref } }, set);
}

/** Bindung lösen: die zuletzt bekannten Felder werden eigene. */
export function unbind(stats: Stats, def: FieldSet | null): Stats {
  const fields = (def ? def.fields : stats.fields).map((f) => ({ ...f }));
  return { ...stats, def: null, fields };
}

/** Ein Feldsatz aus den eigenen Feldern (dieselben Kennungen – gebundene Blöcke behalten ihre Werte). */
export function toFieldSet(stats: Stats): Stats {
  return { title: stats.title, define: true, def: null, fields: stats.fields.map((f) => ({ ...f })), values: {} };
}

/** Text einer neuen Seite, die nur einen Feldsatz trägt (für „Als Feldsatz im Regelwerk merken“). */
export function fieldSetDoc(key: string, fieldSet: Stats): DocNode {
  const data: BlockData = { id: key, kind: 'stats', stats: fieldSet };
  return { type: 'doc', content: [{ type: 'wwBlock', attrs: { data } }, { type: 'paragraph' }] };
}

/**
 * „Rückgängig“ für „Als Feldsatz merken“, angewandt auf den **jetzigen** Stand: ist der Block noch an `ref` gebunden,
 * bekommt er die alten eigenen Felder zurück. Werte bleiben, auch die seitdem eingetragenen (gleiche Kennungen).
 */
export function undoKeepAsSet(stats: Stats, ref: Ref, fields: readonly StatField[]): Stats {
  if (!stats.def || !sameRef(stats.def, ref)) return stats;
  return { ...stats, def: null, fields: fields.map((f) => ({ ...f })) };
}

/** „1 Werte-Block folgt ihr“ / „3 Werte-Blöcke folgen ihr“ – für die Zeile unter einer Feldliste. */
export function followersText(n: number): string {
  if (n === 0) return 'noch folgt ihr kein Werte-Block';
  return n === 1 ? '1 Werte-Block folgt ihr' : `${n} Werte-Blöcke folgen ihr`;
}

/** Wie viele Werte-Blöcke an diesen Feldsatz gebunden sind. */
export function fieldSetUsage(pages: Iterable<Page>, ref: Ref): number {
  let n = 0;
  for (const p of pages) {
    if (p.deletedAt !== null) continue;
    for (const b of blockSources(p)) {
      const s = statsOf(b);
      if (s && !s.define && s.def && sameRef(s.def, ref)) n++;
    }
  }
  return n;
}

// ---------------------------------------------------------------- Lebenspunkte

/**
 * Das Feld der Lebenspunkte: ein Feld mit „zählt als Lebenspunkte“ (Vorrat vor Zahl), sonst der erste Vorrat namens
 * TP, HP, LP … und zuletzt eine Zahl mit so einem Namen. Ein Feld mit `life: false` zählt nie.
 */
export function lifeField(fields: readonly StatField[]): StatField | undefined {
  const usable = fields.filter((f) => f.type !== 'text' && f.life !== false);
  const named = (f: StatField) => LIFE_NAME.test(f.name.trim());
  return (
    usable.find((f) => f.life === true && f.type === 'pool') ??
    usable.find((f) => f.life === true) ??
    usable.find((f) => f.type === 'pool' && named(f)) ??
    usable.find((f) => f.type === 'number' && named(f))
  );
}

export interface Life {
  fieldId: string;
  /** Name des Feldes, wie der Spielleiter es nennt (leer = „Lebenspunkte“). */
  name: string;
  cur: number;
  max: number;
  /** Ein Vorrat (aktuell / höchstens) – sonst eine Zahl, die als volles Höchstes gilt. */
  pool: boolean;
}

/** Lebenspunkte eines Werte-Blocks. Ohne eigenen Wert gilt die Vorgabe als voll; ohne beides: null. */
export function lifeOf(stats: Stats, fields: readonly StatField[]): Life | null {
  const f = lifeField(fields);
  if (!f) return null;
  const v = valueOf(stats, f);
  const name = f.name.trim() || 'Lebenspunkte';
  if (f.type === 'pool') {
    if (isPool(v)) return { fieldId: f.id, name, cur: v.cur, max: v.max, pool: true };
    const n = typeof v === 'number' ? v : typeof v === 'string' ? parseNumber(v) : null;
    return n === null ? null : { fieldId: f.id, name, cur: n, max: n, pool: true };
  }
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseNumber(v) : isPool(v) ? v.max : null;
  return n === null ? null : { fieldId: f.id, name, cur: n, max: n, pool: false };
}

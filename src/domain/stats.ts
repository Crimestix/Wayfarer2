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
import type { DocNode, Page, Section } from './types';

/** Zahl, Text, Vorrat (aktuell / höchstens, z. B. Trefferpunkte) oder Rechnung (aus anderen Feldern). */
export type StatType = 'number' | 'text' | 'pool' | 'formula';

export const STAT_TYPE_NAMES: Record<StatType, string> = { number: 'Zahl', text: 'Text', pool: 'Vorrat', formula: 'Rechnung' };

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
  /**
   * Nur bei `formula`: die Rechnung, z. B. `abrunden((Stä - 10) / 2)` oder `[Stä-Mod] + ÜB * [Stä-RW geübt]`.
   * Grammatik (Vertrag, umgesetzt in domain/formula):
   * - Zahlen (`12`, `1,5` oder `1.5`), `+ - * /`, Klammern, Vorzeichen-Minus.
   * - Funktionen `abrunden(x)`, `aufrunden(x)`, `min(a, b, …)`, `max(a, b, …)`.
   * - Namen anderer Felder **desselben Blocks**: als Wort (Buchstaben inkl. Umlaute, Ziffern, `_`; nicht mit Ziffer
   *   beginnend) oder in eckigen Klammern für Namen mit Leerzeichen/Zeichen (`[Stä-Mod]`). Verglichen über
   *   `normalize` (Groß/klein, Umlaute, ß egal). Funktionsnamen gehen vor Feldnamen.
   * - Wert eines Feldes: Zahl = die Zahl; Vorrat = sein Höchstes; Rechnung = deren Ergebnis; Text, der sich als Zahl
   *   lesen lässt = die Zahl. Leer oder unlesbar, unbekannter Name, Kreis, Teilen durch 0 → kein Ergebnis, nur ein
   *   Hinweis („Rechnung: unbekanntes Feld „STA““). Nie blockiert, das Ergebnis wird nie gespeichert.
   */
  expr?: string;
  /** Anzeige mit Vorzeichen („+2“, „−1“, „+0“) – bei Zahl und Rechnung. */
  sign?: true;
  /**
   * Nur bei `number`: Vorgabe als Rechnung (Grammatik wie `expr`), z. B. `[Stä-Mod]` für einen Rettungswurf. Ohne
   * eigenen Wert zeigt das Feld ihr Ergebnis und folgt so den anderen Werten; ein eingetragener Wert geht vor (geübt).
   */
  auto?: string;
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
  /**
   * Anordnung als Wertekasten (wie im Buch). Nur an Feldlisten (`define`) oder eigenen Feldern – gebundene Blöcke lesen
   * sie aus ihrer Feldliste und bekommen nie eine Kopie (siehe `layoutOf`).
   */
  layout?: StatLayout;
}

// ---------------------------------------------------------------- Anordnung als Wertekasten

/**
 * Teil einer Zeilenvorlage. `f` = Kennung eines Feldes.
 * - Text: steht so da
 * - `{ f }`: der gezeigte Wert des Feldes
 * - `{ opt }`: nur, wenn jedes direkt darin genannte Feld (nicht in tieferem opt/first) „da“ ist
 * - `{ first }`: die erste Möglichkeit, deren direkte Felder alle da sind; sonst die erste mit wenigstens einem; sonst nichts
 * „Da“ = hat einen Wert (eigenen oder Vorgabe; Rechnung: ein Ergebnis) oder wurde mit „+ Wert“ geöffnet.
 */
export type StatTplPart = string | { f: string } | { opt: StatTpl } | { first: StatTpl[] };
export type StatTpl = StatTplPart[];

export interface StatLine {
  /** Fette Beschriftung vorn („RK“); '' = keine. */
  label: string;
  tpl: StatTpl;
  /** Auf derselben Zeile wie die vorige weiter („RK 17   Initiative +7 (17)“). */
  join?: true;
  /** Immer zeigen, auch leer (dann mit „–“), wie „Sprachen –“ im Buch. */
  always?: true;
}

export interface StatGrid {
  /** Spaltenköpfe nach der Spalte des Wertes, z. B. ["Mod", "RW"]. */
  heads: string[];
  /** Je Zeile: Beschriftung und Felder [Wert, …eines je Kopf]. Fehlt eine Kennung, steht „–“. */
  rows: { label: string; fields: string[] }[];
  /** Zeilen je Hälfte (zwei Hälften nebeneinander); 0 = eine Tabelle. */
  split: number;
}

export type StatPart =
  | { kind: 'subtitle'; tpl: StatTpl }
  | { kind: 'lines'; lines: StatLine[] }
  | { kind: 'grid'; grid: StatGrid };

/** Kleines Format für Einleitungen und Vorschläge: Text, fett (b) oder kursiv (i). */
export type StatInline = string | { type: 'b' | 'i'; text: string };
export type StatPara = StatInline[];

export interface StatEntryPreset {
  /** Name im Menü („Nahkampfangriff“); fehlt = `name`. */
  label?: string;
  /** Eingesetzter Name des Eintrags („[Angriff]“). */
  name: string;
  /** Steht als „ (usage)“ im Namen („3-mal täglich“). */
  usage?: string;
  /** Absätze; der erste setzt den Absatz des Namens nach einem Leerzeichen fort. */
  body: StatPara[];
}

export interface StatSectionKind {
  /** Fest innerhalb einer Anordnung („traits“, „legendary“). */
  key: string;
  /** Überschrift („Legendäre Aktionen“) – wird über normalize() wiedererkannt. */
  title: string;
  /** Eine Zeile unter dem Titel im Menü „+ Abschnitt“. */
  note?: string;
  /** Absätze unter der Überschrift beim Anlegen. Ein fetter Anfang = Beschriftung der Einleitung (nie ein Eintrag). */
  intro?: StatPara[];
  /** Kommt mit „/Wertekasten“ und Vorlagen gleich mit. */
  initial?: true;
  presets?: StatEntryPreset[];
}

export interface StatLayout {
  parts: StatPart[];
  /** Reihenfolge wie im Buch; „+ Abschnitt“ setzt in dieser Reihenfolge ein. */
  sections: StatSectionKind[];
  /** Schließt den Namen eines Eintrags ab, im deutschen Druck „:“ („Mehrfachangriff:“). */
  entryEnd: string;
}

/** Ein Feldsatz in der Kampagne. */
export interface FieldSet {
  ref: Ref;
  /** Titel des Blocks (leer = „Werte“). */
  title: string;
  pageTitle: string;
  inRules: boolean;
  fields: StatField[];
  /** Anordnung als Wertekasten, wenn die Feldliste eine hat. */
  layout?: StatLayout;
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
  const type: StatType = r['type'] === 'text' || r['type'] === 'pool' || r['type'] === 'formula' ? r['type'] : 'number';
  const f: StatField = { id: r['id'], name: typeof r['name'] === 'string' ? r['name'] : '', type };
  if (isNum(r['min'])) f.min = r['min'];
  if (isNum(r['max'])) f.max = r['max'];
  if (typeof r['life'] === 'boolean') f.life = r['life'];
  if (typeof r['dflt'] === 'string' || isNum(r['dflt'])) f.dflt = r['dflt'];
  // Rechnung und Vorzeichen bleiben erhalten (auch wenn die Art wechselt – nichts geht verloren).
  if (typeof r['expr'] === 'string') f.expr = r['expr'];
  if (r['sign'] === true) f.sign = true;
  if (typeof r['auto'] === 'string' && r['auto'].trim() !== '') f.auto = r['auto'];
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
  const layout = reviveLayout(r['layout']);
  if (layout) stats.layout = layout;
  return stats;
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function reviveTpl(raw: unknown): StatTpl {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((p): StatTplPart[] => {
    if (typeof p === 'string') return [p];
    if (!isObj(p)) return [];
    if (typeof p['f'] === 'string' && p['f'] !== '') return [{ f: p['f'] }];
    if (Array.isArray(p['opt'])) return [{ opt: reviveTpl(p['opt']) }];
    if (Array.isArray(p['first'])) return [{ first: p['first'].filter(Array.isArray).map(reviveTpl) }];
    return [];
  });
}

function revivePara(raw: unknown): StatPara | null {
  if (!Array.isArray(raw)) return null;
  return raw.flatMap((x): StatInline[] => {
    if (typeof x === 'string') return [x];
    if (isObj(x) && (x['type'] === 'b' || x['type'] === 'i') && typeof x['text'] === 'string') return [{ type: x['type'], text: x['text'] }];
    return [];
  });
}

const reviveParas = (raw: unknown): StatPara[] => (Array.isArray(raw) ? raw.map(revivePara).filter((p): p is StatPara => p !== null) : []);

function revivePart(raw: unknown): StatPart | null {
  if (!isObj(raw)) return null;
  if (raw['kind'] === 'subtitle') return Array.isArray(raw['tpl']) ? { kind: 'subtitle', tpl: reviveTpl(raw['tpl']) } : null;
  if (raw['kind'] === 'lines') {
    if (!Array.isArray(raw['lines'])) return null;
    const lines = raw['lines'].flatMap((l): StatLine[] => {
      if (!isObj(l) || !Array.isArray(l['tpl'])) return [];
      const line: StatLine = { label: typeof l['label'] === 'string' ? l['label'] : '', tpl: reviveTpl(l['tpl']) };
      if (l['join'] === true) line.join = true;
      if (l['always'] === true) line.always = true;
      return [line];
    });
    return { kind: 'lines', lines };
  }
  if (raw['kind'] === 'grid') {
    const g = raw['grid'];
    if (!isObj(g) || !Array.isArray(g['rows'])) return null;
    const heads = Array.isArray(g['heads']) ? g['heads'].filter((h): h is string => typeof h === 'string') : [];
    const rows = g['rows'].flatMap((r) =>
      isObj(r) && Array.isArray(r['fields']) ? [{ label: typeof r['label'] === 'string' ? r['label'] : '', fields: r['fields'].filter((f): f is string => typeof f === 'string') }] : [],
    );
    const split = isNum(g['split']) && g['split'] >= 0 ? Math.floor(g['split']) : 0;
    return { kind: 'grid', grid: { heads, rows, split } };
  }
  return null;
}

function reviveKind(raw: unknown): StatSectionKind | null {
  if (!isObj(raw) || typeof raw['key'] !== 'string' || raw['key'] === '' || typeof raw['title'] !== 'string') return null;
  const k: StatSectionKind = { key: raw['key'], title: raw['title'] };
  if (typeof raw['note'] === 'string') k.note = raw['note'];
  if (Array.isArray(raw['intro'])) k.intro = reviveParas(raw['intro']);
  if (raw['initial'] === true) k.initial = true;
  if (Array.isArray(raw['presets'])) {
    k.presets = raw['presets'].flatMap((p): StatEntryPreset[] => {
      if (!isObj(p) || typeof p['name'] !== 'string') return [];
      const out: StatEntryPreset = { name: p['name'], body: reviveParas(p['body']) };
      if (typeof p['label'] === 'string') out.label = p['label'];
      if (typeof p['usage'] === 'string') out.usage = p['usage'];
      return [out];
    });
  }
  return k;
}

/** Anordnung aus der Datei: Unbrauchbares fällt weg, alles Brauchbare bleibt; ohne Anordnung undefined. */
export function reviveLayout(raw: unknown): StatLayout | undefined {
  if (!isObj(raw) || (!Array.isArray(raw['parts']) && !Array.isArray(raw['sections']))) return undefined;
  const parts = Array.isArray(raw['parts']) ? raw['parts'].flatMap((p) => revivePart(p) ?? []) : [];
  const seen = new Set<string>();
  const sections = (Array.isArray(raw['sections']) ? raw['sections'] : []).flatMap((x) => {
    const k = reviveKind(x);
    if (!k || seen.has(k.key)) return [];
    seen.add(k.key);
    return [k];
  });
  const entryEnd = typeof raw['entryEnd'] === 'string' ? raw['entryEnd'] : ':';
  return { parts, sections, entryEnd };
}

/** Kennungen aller Felder, die eine Anordnung nennt (Reihenfolge wie darin, ohne Doppelte). */
export function layoutFieldIds(layout: StatLayout): string[] {
  const out: string[] = [];
  const add = (id: string) => {
    if (!out.includes(id)) out.push(id);
  };
  const walk = (tpl: StatTpl) => {
    for (const p of tpl) {
      if (typeof p === 'string') continue;
      if ('f' in p) add(p.f);
      else if ('opt' in p) walk(p.opt);
      else p.first.forEach(walk);
    }
  };
  for (const part of layout.parts) {
    if (part.kind === 'subtitle') walk(part.tpl);
    else if (part.kind === 'lines') part.lines.forEach((l) => walk(l.tpl));
    else part.grid.rows.forEach((r) => r.fields.forEach(add));
  }
  return out;
}

/**
 * Die Anordnung, nach der ein Block gezeigt wird: eine Feldliste ihre eigene; ein gebundener Block die seiner
 * Feldliste (sonst eine eigene, falls er eine hat); eigene Felder ihre eigene. null = keine (Raster wie bisher).
 */
export function layoutOf(stats: Stats, def: FieldSet | null): StatLayout | null {
  if (stats.define) return stats.layout ?? null;
  if (stats.def || def) return def?.layout ?? stats.layout ?? null;
  return stats.layout ?? null;
}

/**
 * Anordnung einer Feldliste nachtragen (nur dazu, nie weg): fehlt `layout`, kommt die geplante dazu; Felder, die die
 * geplante Anordnung nennt, die der Feldliste fehlen **und** in `added` stehen (erst mit der Anordnung dazugekommen),
 * kommen hinten an – ein Feld, das der Spielleiter selbst entfernt hat, kommt so nie zurück. Namen, Reihenfolge,
 * Arten, Werte und Vorhandenes bleiben. null, wenn sich nichts ändert (oder es keine Feldliste ist).
 */
export function mergeFieldSetLayout(current: Stats, planned: Stats, added: ReadonlySet<string> = new Set()): Stats | null {
  if (!current.define || !planned.layout) return null;
  const have = new Set(current.fields.map((f) => f.id));
  const wanted = new Set(layoutFieldIds(planned.layout));
  const extra = planned.fields.filter((f) => wanted.has(f.id) && added.has(f.id) && !have.has(f.id)).map((f) => ({ ...f }));
  if (current.layout && extra.length === 0) return null;
  const next: Stats = { ...current, fields: [...current.fields, ...extra] };
  if (!current.layout) next.layout = planned.layout;
  return next;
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
 * folgt er dem Feldsatz aus `soleFieldSet` – oder, wenn es mehrere gibt, `usual` (der im Bereich übliche, siehe
 * `usualFieldSet`). Sonst eigene Felder; die Auswahl im Block nennt immer alle Feldlisten.
 */
export function emptyStats(sets: readonly FieldSet[], inRules: boolean, usual: FieldSet | null = null): Stats {
  if (inRules && !sets.some((s) => s.inRules)) return { title: '', define: true, def: null, fields: [], values: {} };
  const only = soleFieldSet(sets) ?? usual;
  return only ? { title: '', def: { ...only.ref }, fields: only.fields.map((f) => ({ ...f })), values: {} } : { title: '', def: null, fields: [], values: {} };
}

/**
 * Die Feldliste für einen neuen Wertekasten („/Wertekasten“): eine mit Abschnitten in ihrer Anordnung – die im Bereich
 * übliche, wenn sie eine hat, sonst die erste im Regelwerk, sonst die erste. null, wenn keine eine Anordnung hat.
 */
export function statblockFieldSet(sets: readonly FieldSet[], usual: FieldSet | null): FieldSet | null {
  const fit = sets.filter((s) => (s.layout?.sections.length ?? 0) > 0);
  if (usual && fit.includes(usual)) return usual;
  return fit.find((s) => s.inRules) ?? fit[0] ?? null;
}

/** Werte eines neuen Wertekastens: gebunden an `statblockFieldSet`, sonst wie ein neuer Werte-Block (`fallback`). */
export function statblockStats(sets: readonly FieldSet[], usual: FieldSet | null, fallback: () => Stats): Stats {
  const fs = statblockFieldSet(sets, usual);
  return fs ? { title: '', def: { ...fs.ref }, fields: fs.fields.map((f) => ({ ...f })), values: {} } : fallback();
}

const statsOf = (b: BlockData): Stats | null => (b.kind === 'stats' ? b.stats : null);


const sectionOfPage = (p: Pick<Page, 'isTemplate' | 'story' | 'area'>): Section => (p.isTemplate ? 'templates' : p.story ? 'story' : (p.area ?? 'world'));

/**
 * Die Feldliste, der Werte-Blöcke in diesem Bereich am häufigsten folgen (im Bestiarium etwa „Wesen“) – Vorgabe für
 * einen neuen Werte-Block, wenn es mehrere Feldlisten gibt. Bei Gleichstand oder ohne Gefolge keine: dann wählt der
 * Spielleiter selbst. Nur ein Vorschlag, nichts wird eingeschränkt.
 */
export function usualFieldSet(sets: readonly FieldSet[], pages: Iterable<Page>, section: Section): FieldSet | null {
  if (sets.length < 2) return null;
  const count = new Map<string, number>();
  const key = (r: Ref) => `${r.page}\u0000${r.key}`;
  const known = new Set(sets.map((s) => key(s.ref)));
  for (const p of pages) {
    if (p.deletedAt !== null || sectionOfPage(p) !== section) continue;
    for (const b of blockSources(p)) {
      const s = statsOf(b);
      if (!s || s.define || !s.def || !known.has(key(s.def))) continue;
      count.set(key(s.def), (count.get(key(s.def)) ?? 0) + 1);
    }
  }
  let best: FieldSet | null = null;
  let most = 0;
  let tie = false;
  for (const s of sets) {
    const n = count.get(key(s.ref)) ?? 0;
    if (n > most) {
      best = s;
      most = n;
      tie = false;
    } else if (n === most && n > 0) tie = true;
  }
  return tie ? null : best;
}

/** Alle Feldsätze auf Seiten außerhalb des Papierkorbs: Regelwerk zuerst, dann nach Titel. */
export function findFieldSets(pages: Iterable<Page>): FieldSet[] {
  const sets: FieldSet[] = [];
  for (const p of pages) {
    if (p.deletedAt !== null) continue;
    for (const b of blockSources(p)) {
      const s = statsOf(b);
      if (!s?.define) continue;
      const set: FieldSet = { ref: { page: p.id, key: b.id }, title: s.title, pageTitle: displayTitle(p), inRules: p.area === 'rules', fields: s.fields };
      if (s.layout) set.layout = s.layout;
      sets.push(set);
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
  // Eine Rechnung hat keinen eigenen Wert – ihr Ergebnis entsteht beim Anzeigen.
  if (field.type === 'formula') return withDef(stats, def);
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
      for (const k of ['min', 'max', 'life', 'dflt', 'expr', 'sign', 'auto'] as const) if (next[k] === undefined) delete next[k];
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

/**
 * Eingabe der Vorgabe einer Zahl: „= [Stä-Mod]“ ist eine Rechnung (`auto`), sonst eine feste Vorgabe wie bei
 * `parseDefault`. Die jeweils andere Angabe fällt weg (Änderung für `editField`).
 */
export function numberDefault(raw: string): Pick<StatField, 'dflt' | 'auto'> {
  const t = raw.trim();
  if (t.startsWith('=')) {
    const expr = t.slice(1).trim();
    return { auto: expr === '' ? undefined : expr, dflt: undefined };
  }
  return { dflt: parseDefault('number', raw), auto: undefined };
}

/** Eingabe einer Grenze (Min/Max): eine Zahl, sonst keine Grenze. */

export function parseBound(raw: string): number | undefined {
  return parseNumber(raw) ?? undefined;
}

/**
 * Ein neues Feld aus den Eingaben „Name, Art, Min, Max“ – null ohne Namen. Grenzen nur bei Zahl und Vorrat; bei einer
 * Rechnung steht in `expr` die Rechnung (sie darf auch leer oder noch fehlerhaft sein).
 */
export function newFieldFrom(name: string, type: StatType, min: string, max: string, expr = ''): Omit<StatField, 'id'> | null {
  if (name.trim() === '') return null;
  const f: Omit<StatField, 'id'> = { name: name.trim(), type };
  if (type === 'formula') {
    if (expr.trim() !== '') f.expr = expr.trim();
    return f;
  }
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

/**
 * Bindung lösen: die zuletzt bekannten Felder werden eigene – und die Anordnung als Wertekasten kommt mit (sonst fiele
 * der Block auf das Raster zurück und verlöre seine Abschnitte im Menü).
 */
export function unbind(stats: Stats, def: FieldSet | null): Stats {
  const fields = (def ? def.fields : stats.fields).map((f) => ({ ...f }));
  const next: Stats = { ...stats, def: null, fields };
  const layout = def?.layout ?? stats.layout;
  if (layout) next.layout = layout;
  return next;
}

/** Ein Feldsatz aus den eigenen Feldern (dieselben Kennungen – gebundene Blöcke behalten ihre Werte), mit Anordnung. */
export function toFieldSet(stats: Stats): Stats {
  const out: Stats = { title: stats.title, define: true, def: null, fields: stats.fields.map((f) => ({ ...f })), values: {} };
  if (stats.layout) out.layout = stats.layout;
  return out;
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
  const usable = fields.filter((f) => f.type !== 'text' && f.type !== 'formula' && f.life !== false);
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

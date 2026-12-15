/**
 * Baustein „Stufen“: eine Tabelle nach Stufe (Zeilen 1–20 als Vorgabe, frei einstellbar), Spalten wie Felder in
 * „Werte“ – Zahl, Text oder Verweise auf Seiten. Regelunabhängig: Klassen (Übungsbonus, Merkmale, Zauberplätze),
 * Ränge, Ruf-Stufen, Wachstum einer Siedlung …
 *
 * Datenmodell (Vertrag) und Verhalten: Laden/Reparieren, Zellen setzen, Spalten bearbeiten. Komponenten rechnen nicht.
 *
 * - Zellen hängen an der Kennung der Spalte, nicht am Namen: Umbenennen behält jeden Wert. Was keiner Spalte mehr
 *   gehört, bleibt gespeichert (Namen unter `gone`), bis man es ausdrücklich entfernt.
 * - Gespeichert werden nur Stufen mit Inhalt (`rows`, aufsteigend, jede Stufe höchstens einmal); leere Zellen fehlen.
 *   Angezeigt werden die Stufen `first` bis `last`.
 * - Verweise sind Seiten (wie `pageLink`: Kennung + zuletzt bekannter Titel) – nie bloßer Text, damit eine spätere
 *   Spielerseite „Merkmale auf Stufe 3“ lesen kann.
 */
import { formatNumber } from './formula';
import { normalize } from './search';
import { parseNumber } from './stats';

/** Zahl, Text oder Verweise auf Seiten. */
export type LevelColumnType = 'number' | 'text' | 'refs';

export const LEVEL_COLUMN_TYPE_NAMES: Record<LevelColumnType, string> = { number: 'Zahl', text: 'Text', refs: 'Verweise' };

export interface LevelColumn {
  id: string;
  name: string;
  type: LevelColumnType;
  /** Zahl mit Vorzeichen zeigen („+2“). */
  sign?: true;
}

/** Verweis in einer Zelle: Seite und der zuletzt bekannte Titel (Anzeige folgt immer dem aktuellen Titel). */
export interface LevelLink {
  id: string;
  label: string;
  /** Zusatz hinter dem Verweis, wie gedruckt, ohne Klammern („einmalig“, „Zauber des 6. Grades“). */
  note?: string;
}

/** Inhalt einer Zelle: Zahl, Text (auch Unlesbares in einer Zahlenspalte – nie abgelehnt) oder Verweise. */
export type LevelCell = number | string | LevelLink[];

export interface LevelRow {
  level: number;
  /** Zellen nach Kennung der Spalte. */
  cells: Record<string, LevelCell>;
}

export interface Levels {
  title: string;
  /** Erste und letzte gezeigte Stufe (Vorgabe 1 und 20). */
  first: number;
  last: number;
  columns: LevelColumn[];
  rows: LevelRow[];
  /** Namen von Spalten, die es nicht mehr gibt, deren Zellen aber noch gespeichert sind. */
  gone?: Record<string, string>;
}

export const LEVELS_FIRST = 1;
export const LEVELS_LAST = 20;

/** Höchstens so viele Stufen zeigt ein Block (Schutz vor einem Tippfehler wie „1–20000“). */
export const LEVELS_SPAN = 100;

/** Ein neuer, leerer Stufen-Block: Stufen 1–20, noch keine Spalten. */
export function emptyLevels(): Levels {
  return { title: '', first: LEVELS_FIRST, last: LEVELS_LAST, columns: [], rows: [] };
}

// ---------------------------------------------------------------- Laden

const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x);
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

function reviveColumn(raw: unknown): LevelColumn | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r['id'] !== 'string' || r['id'] === '') return null;
  const type: LevelColumnType = r['type'] === 'text' || r['type'] === 'refs' ? r['type'] : 'number';
  const c: LevelColumn = { id: r['id'], name: typeof r['name'] === 'string' ? r['name'] : '', type };
  if (r['sign'] === true) c.sign = true;
  return c;
}

function reviveLinks(raw: unknown[]): LevelLink[] {
  return raw.flatMap((x) => {
    if (typeof x !== 'object' || x === null) return [];
    const r = x as Record<string, unknown>;
    if (typeof r['id'] !== 'string' || r['id'] === '') return [];
    const link: LevelLink = { id: r['id'], label: typeof r['label'] === 'string' ? r['label'] : '' };
    if (typeof r['note'] === 'string' && r['note'].trim() !== '') link.note = r['note'];
    return [link];
  });
}

function reviveCell(raw: unknown): LevelCell | null {
  if (isNum(raw)) return raw;
  if (typeof raw === 'string') return raw.trim() === '' ? null : raw;
  if (Array.isArray(raw)) {
    const links = reviveLinks(raw);
    return links.length ? links : null;
  }
  return null;
}

/** Stufen aus der Datei oder der Zwischenablage: Fehlendes und Falsches wird ergänzt, nichts Brauchbares fällt weg. */
export function reviveLevels(raw: unknown): Levels {
  const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const seen = new Set<string>();
  const columns = (Array.isArray(r['columns']) ? r['columns'] : []).flatMap((x) => {
    const c = reviveColumn(x);
    if (!c || seen.has(c.id)) return [];
    seen.add(c.id);
    return [c];
  });
  const byLevel = new Map<number, Record<string, LevelCell>>();
  for (const x of Array.isArray(r['rows']) ? r['rows'] : []) {
    if (typeof x !== 'object' || x === null) continue;
    const row = x as Record<string, unknown>;
    if (!isInt(row['level']) || typeof row['cells'] !== 'object' || row['cells'] === null) continue;
    const cells = byLevel.get(row['level']) ?? {};
    for (const [k, v] of Object.entries(row['cells'] as Record<string, unknown>)) {
      const c = reviveCell(v);
      if (c !== null && !(k in cells)) cells[k] = c;
    }
    if (Object.keys(cells).length) byLevel.set(row['level'], cells);
  }
  const rows = [...byLevel.entries()].sort((a, b) => a[0] - b[0]).map(([level, cells]) => ({ level, cells }));
  const first = isInt(r['first']) ? r['first'] : LEVELS_FIRST;
  const last = isInt(r['last']) ? r['last'] : LEVELS_LAST;
  const range = levelRange(first, last);
  const levels: Levels = { title: typeof r['title'] === 'string' ? r['title'] : '', ...range, columns, rows };
  if (typeof r['gone'] === 'object' && r['gone'] !== null) {
    const gone: Record<string, string> = {};
    for (const [k, v] of Object.entries(r['gone'] as Record<string, unknown>)) if (typeof v === 'string') gone[k] = v;
    if (Object.keys(gone).length) levels.gone = gone;
  }
  return levels;
}

// ---------------------------------------------------------------- Stufen

/** Ein brauchbarer Bereich: ganze Zahlen, letzte ≥ erste, höchstens `LEVELS_SPAN` Stufen. */
export function levelRange(first: number, last: number): { first: number; last: number } {
  const f = Math.max(-999, Math.min(999, Math.round(first)));
  const l = Math.max(f, Math.min(f + LEVELS_SPAN - 1, Math.round(last)));
  return { first: f, last: l };
}

/** Die gezeigten Stufen, aufsteigend. */
export function shownLevels(levels: Pick<Levels, 'first' | 'last'>): number[] {
  const out: number[] = [];
  for (let n = levels.first; n <= levels.last; n++) out.push(n);
  return out;
}

/** Erste und letzte Stufe ändern. Zeilen außerhalb bleiben gespeichert (siehe `hiddenRows`). */
export function setLevelRange(levels: Levels, first: number, last: number): Levels {
  return { ...levels, ...levelRange(first, last) };
}

/** Stufen mit Inhalt außerhalb des gezeigten Bereichs – nichts geht verloren, es wird nur nicht gezeigt. */
export function hiddenRows(levels: Levels): number[] {
  return levels.rows.filter((r) => r.level < levels.first || r.level > levels.last).map((r) => r.level);
}

export function cellOf(levels: Levels, level: number, columnId: string): LevelCell | undefined {
  return levels.rows.find((r) => r.level === level)?.cells[columnId];
}

/** Eine Zelle setzen. Leer (oder keine Verweise) löscht sie; eine Zeile ohne Zellen fällt weg. */
function putCell(levels: Levels, level: number, columnId: string, cell: LevelCell | null): Levels {
  const rows = levels.rows.map((r) => ({ level: r.level, cells: { ...r.cells } }));
  let row = rows.find((r) => r.level === level);
  if (!row) {
    if (cell === null) return levels;
    row = { level, cells: {} };
    rows.push(row);
  }
  if (cell === null) delete row.cells[columnId];
  else row.cells[columnId] = cell;
  return { ...levels, rows: rows.filter((r) => Object.keys(r.cells).length > 0).sort((a, b) => a.level - b.level) };
}

/**
 * Eingabe in eine Zelle. Zahlenspalte: was sich als Zahl lesen lässt, wird Zahl, sonst bleibt der Text (nie
 * abgelehnt). „—“, „–“ und „-“ allein heißen „nichts“. Leer löscht.
 */
export function setCellText(levels: Levels, level: number, column: LevelColumn, raw: string): Levels {
  const t = raw.trim();
  if (t === '' || /^[—–-]$/.test(t)) return putCell(levels, level, column.id, null);
  if (column.type === 'number') return putCell(levels, level, column.id, parseNumber(t) ?? t);
  return putCell(levels, level, column.id, t);
}

/** Verweise einer Zelle (in einer Verweis-Spalte; anderes zählt nicht). */
export function cellLinks(cell: LevelCell | undefined): LevelLink[] {
  return Array.isArray(cell) ? cell : [];
}

/** Einen Verweis anhängen – dieselbe Seite steht höchstens einmal in einer Zelle. */
export function addCellLink(levels: Levels, level: number, columnId: string, link: LevelLink): Levels {
  const cur = cellLinks(cellOf(levels, level, columnId));
  if (cur.some((l) => l.id === link.id)) return levels;
  return putCell(levels, level, columnId, [...cur, { id: link.id, label: link.label, ...(link.note ? { note: link.note } : {}) }]);
}

export function removeCellLink(levels: Levels, level: number, columnId: string, pageId: string): Levels {
  const next = cellLinks(cellOf(levels, level, columnId)).filter((l) => l.id !== pageId);
  return putCell(levels, level, columnId, next.length ? next : null);
}

/** Text einer Zelle zum Anzeigen und Bearbeiten (Zahl mit Vorzeichen, wenn die Spalte es will; Verweise: Titel). */
export function cellText(cell: LevelCell | undefined, column: Pick<LevelColumn, 'sign'>): string {
  if (cell === undefined) return '';
  if (typeof cell === 'number') return formatNumber(cell, column.sign === true);
  if (typeof cell === 'string') return cell;
  return cell.map((l) => (l.note ? `${l.label} (${l.note})` : l.label)).join(', ');
}

// ---------------------------------------------------------------- Spalten

export function addColumn(levels: Levels, column: Omit<LevelColumn, 'id'>, mkId: () => string): Levels {
  return { ...levels, columns: [...levels.columns, { ...column, id: mkId() }] };
}

export function editColumn(levels: Levels, id: string, change: Partial<Omit<LevelColumn, 'id'>>): Levels {
  return {
    ...levels,
    columns: levels.columns.map((c) => {
      if (c.id !== id) return c;
      const next: LevelColumn = { ...c, ...change };
      if (next.sign !== true) delete next.sign;
      return next;
    }),
  };
}

export function moveColumn(levels: Levels, id: string, dir: -1 | 1): Levels {
  const i = levels.columns.findIndex((c) => c.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= levels.columns.length) return levels;
  const columns = [...levels.columns];
  [columns[i], columns[j]] = [columns[j]!, columns[i]!];
  return { ...levels, columns };
}

/** Spalte entfernen – ihre Zellen bleiben gespeichert (unter „Nicht mehr in den Spalten“). */
export function removeColumn(levels: Levels, id: string): Levels {
  const c = levels.columns.find((x) => x.id === id);
  if (!c) return levels;
  const next: Levels = { ...levels, columns: levels.columns.filter((x) => x.id !== id) };
  if (levels.rows.some((r) => id in r.cells)) next.gone = { ...levels.gone, [id]: c.name };
  return next;
}

/** Zellen ohne Spalte, je Spalte: Name (soweit bekannt) und wie viele Stufen etwas darin haben. */
export function orphanColumns(levels: Levels): { id: string; name: string; count: number }[] {
  const ids = new Set(levels.columns.map((c) => c.id));
  const count = new Map<string, number>();
  for (const r of levels.rows) for (const k of Object.keys(r.cells)) if (!ids.has(k)) count.set(k, (count.get(k) ?? 0) + 1);
  return [...count.entries()].map(([id, n]) => ({ id, name: levels.gone?.[id] ?? '', count: n }));
}

/** Zellen einer entfernten Spalte zurückholen: als neue Spalte unter ihrem alten Namen (Art nach dem Inhalt). */
export function restoreColumn(levels: Levels, id: string): Levels {
  if (levels.columns.some((c) => c.id === id)) return levels;
  const cells = levels.rows.flatMap((r) => (id in r.cells ? [r.cells[id]!] : []));
  if (!cells.length) return levels;
  const type: LevelColumnType = cells.some((c) => Array.isArray(c)) ? 'refs' : cells.every((c) => typeof c === 'number') ? 'number' : 'text';
  const next: Levels = { ...levels, columns: [...levels.columns, { id, name: levels.gone?.[id] ?? '', type }] };
  if (levels.gone && id in levels.gone) {
    const gone = { ...levels.gone };
    delete gone[id];
    if (Object.keys(gone).length) next.gone = gone;
    else delete next.gone;
  }
  return next;
}

/** Zellen einer entfernten Spalte endgültig entfernen – nur auf ausdrücklichen Wunsch. */
export function dropOrphanColumn(levels: Levels, id: string): Levels {
  const rows = levels.rows
    .map((r) => {
      if (!(id in r.cells)) return r;
      const cells = { ...r.cells };
      delete cells[id];
      return { level: r.level, cells };
    })
    .filter((r) => Object.keys(r.cells).length > 0);
  const next: Levels = { ...levels, rows };
  if (levels.gone && id in levels.gone) {
    const gone = { ...levels.gone };
    delete gone[id];
    if (Object.keys(gone).length) next.gone = gone;
    else delete next.gone;
  }
  return next;
}

/** „„X“ als Unterseite anlegen“ anbieten? Nur mit Suchwort und ohne Treffer gleichen Titels. */
export function offerNewLink(hits: readonly { title: string }[], query: string): boolean {
  const q = normalize(query.trim());
  return q !== '' && !hits.some((h) => normalize(h.title.trim()) === q);
}

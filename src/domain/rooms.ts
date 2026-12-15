/**
 * Unterkunft: eine Tabelle „Raum | Bestand | Kosten“ (mit Kopfzeile) wird zu einem Block, in dem sich Zimmer buchen
 * lassen. Die Originaltabelle bleibt im Block erhalten. Mit Kalender werden Buchungen nach ihren Nächten wieder frei,
 * ohne Kalender erst, wenn man sie aufhebt.
 */
import type { DocNode } from './types';
import type { ScaleData } from './scale';

export type Room = { name: string; stock: number; price: number; unit: string; suffix: string; seats: number };
/** Verweis auf einen Block einer Seite (`key` = Kennung des Blocks bzw. Schlüssel der Skala). */
export type Ref = { page: string; key: string };
/** Ab Stufe `at` der verknüpften Skala kostet Raum `row` um `reduction` weniger. */
export type Rule = { source: Ref; at: number; reduction: number; row: number };
export type Stay = { row: number; count: number; nights: number; total: number; unit: string; start: number | null };
export type Inn = { original: DocNode; rooms: Room[]; rule?: Rule; stays: Stay[] };

/**
 * Kosten einer Zelle: ganze Zahl, Einheit aus Buchstaben, wahlweise ein Zusatz („2 SM pro Nacht“). Kommazahlen
 * („2,5 GM“) und gemischte Münzen („1 GM 5 SM“) passen nicht – dann wird die Tabelle nicht umgewandelt, statt
 * still mit einem falschen Preis zu rechnen.
 */
export function parseCost(text: string): { price: number; unit: string; suffix: string } | null {
  const m = /^(\d{1,7})\s*(\p{L}+\.?)(\s.*)?$/u.exec(text.trim());
  if (!m || !m[2]) return null;
  const suffix = m[3] ?? '';
  if (/^[\s,;+/]*(und\s+)?\d/u.test(suffix)) return null;
  return { price: Number(m[1]), unit: m[2], suffix };
}

function cellTexts(row: DocNode): { texts: string[]; header: boolean } | null {
  if (row.content?.length !== 3) return null;
  const texts: string[] = [];
  for (const c of row.content) {
    const p = c.content?.[0];
    const plain = c.content?.length === 1 && p?.type === 'paragraph' && !p.content?.some((n) => n.type !== 'text');
    if (!plain || Number(c.attrs?.colspan ?? 1) !== 1 || Number(c.attrs?.rowspan ?? 1) !== 1) return null;
    texts.push(p.content?.map((n) => n.text).join('').trim() ?? '');
  }
  return { texts, header: row.content.every((c) => c.type === 'tableHeader') };
}

const looksLikeRoom = ([name, stock, cost]: string[]) => !!name && /^\d{1,5}$/.test(stock ?? '') && parseCost(cost ?? '') !== null;

/** Tabelle in eine Unterkunft – null, wenn sie nicht genau so aussieht (drei einfache Spalten, Kopfzeile, Zimmer darunter). */
export function parseInn(table: DocNode): Inn | null {
  if (table.type !== 'table' || !table.content || table.content.length < 2) return null;
  const rows: { texts: string[]; header: boolean }[] = [];
  for (const row of table.content) {
    const r = cellTexts(row);
    if (!r) return null;
    rows.push(r);
  }
  // Die erste Zeile ist die Kopfzeile. Sieht sie selbst wie ein Zimmer aus, fehlt die Kopfzeile – sonst wäre das
  // erste Zimmer nur Spaltentitel und nicht buchbar.
  const head = rows[0]!;
  if (!head.header && looksLikeRoom(head.texts)) return null;
  const rooms: Room[] = [];
  for (const { texts } of rows.slice(1)) {
    const [name, stock, cost] = texts;
    const c = parseCost(cost ?? '');
    if (!name || !stock || !/^\d{1,5}$/.test(stock) || !c) return null;
    rooms.push({ name, stock: Number(stock), ...c, seats: /doppelzimmer/i.test(name) ? 2 : 1 });
  }
  return { original: table, rooms, stays: [] };
}

/** Stelle der ersten Tabelle im Text, die sich als Unterkunft eignet – sonst -1. */
export function innTableIndex(doc: DocNode): number {
  return doc.content?.findIndex((n) => parseInn(n) !== null) ?? -1;
}

/** Freie Einheiten eines Raums an diesem Tag (ohne Kalender: alles, was nicht aufgehoben ist, zählt). */
export function remaining(inn: Inn, row: number, day: number | null): number {
  const taken = inn.stays
    .filter((s) => s.row === row && (day === null || s.start === null || (day >= s.start && day < s.start + s.nights)))
    .reduce((a, s) => a + s.count, 0);
  return Math.max(0, (inn.rooms[row]?.stock ?? 0) - taken);
}

/** Preis je Einheit und Nacht – mit Rabatt, wenn die verknüpfte Skala die Stufe erreicht. */
export function quote(inn: Inn, row: number, scale?: ScaleData): number {
  const r = inn.rule;
  const price = inn.rooms[row]?.price ?? 0;
  const applies = r && r.row === row && scale && scale.value !== null && scale.value >= r.at && r.at >= 0 && r.at < scale.steps.length;
  return applies ? Math.max(0, price - r.reduction) : price;
}

/** Buchen: null, wenn die Angaben nicht taugen oder der Bestand in einer der Nächte nicht reicht. */
export function reserve(inn: Inn, row: number, count: number, nights: number, day: number | null, scale?: ScaleData): Inn | null {
  const room = inn.rooms[row];
  if (!room || !Number.isInteger(count) || !Number.isInteger(nights) || nights < 1 || nights > 365 || count < 1) return null;
  for (let n = 0; n < nights; n++) if (count > remaining(inn, row, day === null ? null : day + n)) return null;
  const total = count * nights * quote(inn, row, scale);
  if (!Number.isSafeInteger(total)) return null;
  return { ...inn, stays: [...inn.stays, { row, count, nights, total, unit: room.unit, start: day }] };
}

/** Zeile der Mitschrift zu einer neuen Buchung. */
export function bookingLine(inn: Inn, stay: Stay): string {
  return `${stay.count} × ${inn.rooms[stay.row]?.name ?? 'Raum'} · ${stay.nights} ${stay.nights === 1 ? 'Nacht' : 'Nächte'} · ${stay.total} ${stay.unit}`;
}

/** Zeile der Mitschrift, wenn eine Buchung aufgehoben wird. */
export function cancelLine(inn: Inn, stay: Stay): string {
  return `Aufgehoben · ${stay.count} × ${inn.rooms[stay.row]?.name ?? 'Raum'}`;
}

/** Name, Bestand oder Preis eines Raums ändern; die Originaltabelle zieht mit, Buchungen bleiben. */
export function editRoom(inn: Inn, row: number, change: Partial<Pick<Room, 'name' | 'stock' | 'price' | 'unit' | 'suffix' | 'seats'>>): Inn {
  const room = inn.rooms[row];
  if (!room) return inn;
  const next: Room = { ...room, ...change };
  if (next.name.trim() === '' || !Number.isInteger(next.stock) || next.stock < 0 || !Number.isInteger(next.price) || next.price < 0 || next.unit.trim() === '') return inn;
  const rooms = inn.rooms.map((r, i) => (i === row ? next : r));
  return { ...inn, rooms, original: tableWith(inn.original, row + 1, [next.name, String(next.stock), `${next.price} ${next.unit}${next.suffix}`]) };
}

function tableWith(table: DocNode, rowIndex: number, texts: string[]): DocNode {
  const setCell = (cell: DocNode, text: string): DocNode => ({ ...cell, content: [{ type: 'paragraph', content: text === '' ? [] : [{ type: 'text', text }] }] });
  return {
    ...table,
    content: table.content?.map((row, i) => (i === rowIndex ? { ...row, content: row.content?.map((cell, j) => setCell(cell, texts[j] ?? '')) } : row)),
  };
}

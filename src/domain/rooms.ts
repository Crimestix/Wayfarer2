/**
 * Unterkunft: eine Tabelle „Raum | Bestand | Kosten“ (mit Kopfzeile) wird zu einem Block, in dem sich Zimmer buchen
 * lassen. Die Originaltabelle bleibt im Block erhalten. Mit Kalender werden Buchungen nach ihren Nächten wieder frei,
 * ohne Kalender erst, wenn man sie aufhebt.
 */
import { normalize } from './search';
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

const HEAD_WORDS: readonly (readonly string[])[] = [
  ['raum', 'raume', 'zimmer'],
  ['bestand', 'anzahl'],
  ['kosten', 'preis', 'preise'],
];

/** Hat die Tabelle die Kopfzeile einer Unterkunft (Raum/Zimmer · Bestand/Anzahl · Kosten/Preis)? Die Zimmer darunter zählen hier nicht. */
export function looksLikeInnHead(table: DocNode): boolean {
  const first = table.type === 'table' ? table.content?.[0] : undefined;
  const head = first ? cellTexts(first) : null;
  return !!head && head.texts.every((t, i) => HEAD_WORDS[i]?.includes(normalize(t).replace(/[^a-z]/g, '')) ?? false);
}

/** Warum die Tabelle (noch) keine Unterkunft ergibt – kurz und deutsch. null, wenn sie passt. */
export function innProblem(table: DocNode): string | null {
  if (parseInn(table)) return null;
  if (table.type !== 'table' || !table.content?.length) return 'Das ist keine Tabelle.';
  const rows = table.content.map(cellTexts);
  const bad = rows.findIndex((r) => r === null);
  if (bad >= 0) return `Zeile ${bad + 1}: Es braucht genau drei einfache Spalten (Raum, Bestand, Kosten).`;
  const head = rows[0]!;
  if (!head.header && looksLikeRoom(head.texts)) return 'Es fehlt die Kopfzeile (Raum, Bestand, Kosten).';
  if (rows.length < 2) return 'Es fehlt noch ein Zimmer.';
  for (const [i, r] of rows.entries()) {
    if (i === 0 || !r) continue;
    const [name, stock, cost] = r.texts;
    if (!name) return `Zeile ${i + 1}: Der Raum braucht einen Namen.`;
    if (!/^\d{1,5}$/.test(stock ?? '')) return `Zeile ${i + 1}: Bestand muss eine ganze Zahl sein.`;
    if (!parseCost(cost ?? '')) return `Zeile ${i + 1}: Kosten wie „2 SM“ angeben (ganze Zahl, eine Münze).`;
  }
  return 'Die Tabelle passt nicht zu einer Unterkunft.';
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

const cellOf = (type: 'tableHeader' | 'tableCell', text: string): DocNode => ({ type, content: [{ type: 'paragraph', content: text === '' ? [] : [{ type: 'text', text }] }] });

/** Neue Unterkunft ohne Zimmer: die Originaltabelle hat nur die Kopfzeile „Raum | Bestand | Kosten“. */
export function emptyInn(): Inn {
  return {
    original: { type: 'table', content: [{ type: 'tableRow', content: ['Raum', 'Bestand', 'Kosten'].map((t) => cellOf('tableHeader', t)) }] },
    rooms: [],
    stays: [],
  };
}

/** Ein Zimmer anhängen – samt passender Zeile in der Originaltabelle. Unbrauchbare Angaben: null. */
export function addRoom(inn: Inn, room: Pick<Room, 'name' | 'stock' | 'price' | 'unit' | 'suffix'> & { seats?: number }): Inn | null {
  const name = room.name.trim();
  const unit = room.unit.trim();
  if (name === '' || unit === '' || !Number.isInteger(room.stock) || room.stock < 0 || !Number.isInteger(room.price) || room.price < 0) return null;
  const seats = room.seats ?? (/doppelzimmer/i.test(name) ? 2 : 1);
  const next: Room = { name, stock: room.stock, price: room.price, unit, suffix: room.suffix, seats };
  const row: DocNode = { type: 'tableRow', content: [name, String(next.stock), `${next.price} ${unit}${next.suffix}`].map((t) => cellOf('tableCell', t)) };
  return { ...inn, rooms: [...inn.rooms, next], original: { ...inn.original, content: [...(inn.original.content ?? []), row] } };
}

/** Eingaben für ein neues Zimmer prüfen (wie eine Tabellenzeile): das Zimmer oder kurz, was fehlt. */
export function parseNewRoom(name: string, stock: string, cost: string): { room: Pick<Room, 'name' | 'stock' | 'price' | 'unit' | 'suffix'> } | { problem: string } {
  if (name.trim() === '') return { problem: 'Der Raum braucht einen Namen.' };
  if (!/^\d{1,5}$/.test(stock.trim())) return { problem: 'Bestand als ganze Zahl angeben.' };
  const c = parseCost(cost);
  if (!c) return { problem: 'Kosten wie „2 SM“ angeben (ganze Zahl, eine Münze).' };
  return { room: { name: name.trim(), stock: Number(stock.trim()), ...c } };
}

function tableWith(table: DocNode, rowIndex: number, texts: string[]): DocNode {
  const setCell = (cell: DocNode, text: string): DocNode => ({ ...cell, content: [{ type: 'paragraph', content: text === '' ? [] : [{ type: 'text', text }] }] });
  return {
    ...table,
    content: table.content?.map((row, i) => (i === rowIndex ? { ...row, content: row.content?.map((cell, j) => setCell(cell, texts[j] ?? '')) } : row)),
  };
}

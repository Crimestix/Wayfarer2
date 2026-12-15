import { expect, it } from 'vitest';
import { addRoom, parseNewRoom, bookingLine, cancelLine, editRoom, emptyInn, innProblem, innTableIndex, looksLikeInnHead, parseCost, parseInn, quote, remaining, reserve } from './rooms';
import { newScale } from './scale';
import type { DocNode } from './types';

const tableOf = (rows: string[][], header = false): DocNode => ({
  type: 'table',
  content: rows.map((row, i) => ({
    type: 'tableRow',
    content: row.map((text) => ({ type: header && i === 0 ? 'tableHeader' : 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })),
  })),
});
const table = tableOf([
  ['Raum', 'Bestand', 'Kosten'],
  ['Doppelzimmer', '4', '2 SM pro Nacht'],
  ['Gemeinschaftszimmer', '8', '5 KM Pro Nacht'],
]);
const inn = parseInn(table)!;

it('bewahrt die Originaltabelle und erkennt beide Einheiten', () => {
  expect(inn.original).toEqual(table);
  expect(inn.rooms.map((r) => [r.price, r.unit, r.seats])).toEqual([
    [2, 'SM', 2],
    [5, 'KM', 1],
  ]);
});

it('lehnt unpassende Tabellen ab', () => {
  expect(parseInn({ type: 'table' })).toBeNull();
  expect(parseInn(JSON.parse(JSON.stringify(table).replace('2 SM', 'Preis unbekannt')))).toBeNull();
});

it('rechnet nicht mit Kommapreisen oder gemischten Münzen', () => {
  expect(parseCost('2 SM pro Nacht')).toEqual({ price: 2, unit: 'SM', suffix: ' pro Nacht' });
  expect(parseCost('3 GM für 2 Personen')).toEqual({ price: 3, unit: 'GM', suffix: ' für 2 Personen' });
  for (const bad of ['2,5 GM', '2.5 GM', '1 GM 5 SM', '1 GM, 5 SM', '1 GM und 5 SM', 'GM 2'])
    expect(parseCost(bad), bad).toBeNull();
  expect(parseInn(tableOf([['Raum', 'Bestand', 'Kosten'], ['Suite', '1', '2,5 GM']]))).toBeNull();
});

it('verlangt eine Kopfzeile, statt das erste Zimmer zum Spaltentitel zu machen', () => {
  expect(parseInn(tableOf([['Doppelzimmer', '4', '2 SM'], ['Einzelzimmer', '3', '1 SM']]))).toBeNull();
  // Eine echte Kopfzeile (Kopfzellen) gilt auch dann, wenn ihr Text wie ein Zimmer aussieht.
  expect(parseInn(tableOf([['Zimmer', '1', '1 Preis'], ['Einzelzimmer', '3', '1 SM']], true))?.rooms).toHaveLength(1);
});

it('findet die erste passende Tabelle im Text', () => {
  const doc: DocNode = { type: 'doc', content: [{ type: 'paragraph' }, tableOf([['a', 'b']]), table] };
  expect(innTableIndex(doc)).toBe(2);
  expect(innTableIndex({ type: 'doc', content: [{ type: 'paragraph' }] })).toBe(-1);
});

it('bucht vier Zimmer und gibt sie zum richtigen Kalendertag frei', () => {
  const next = reserve(inn, 0, 4, 2, 11)!;
  expect([10, 11, 12, 13, 11].map((day) => remaining(next, 0, day))).toEqual([4, 0, 0, 4, 0]);
  expect(remaining(next, 1, 11)).toBe(8);
  expect(next.stays[0]?.total).toBe(16);
  expect(reserve(next, 0, 1, 2, 10)).toBeNull();
  expect(reserve(next, 0, 4, 1, 13)).not.toBeNull();
});

it('verhindert Überbuchung und Bruchteile auch ohne Kalender', () => {
  for (const qty of [-1, 0, 0.5, NaN, 5]) expect(reserve(inn, 0, qty, 1, null)).toBeNull();
  expect(remaining(reserve(inn, 1, 3, 2, null)!, 1, 200)).toBe(5);
});

it('rabattiert nur die verknüpfte Zeile und fixiert den bezahlten Preis', () => {
  const hotel = { ...inn, rule: { source: { page: 'p', key: 's' }, at: 3, reduction: 1, row: 0 } };
  const scale = { ...newScale('s'), value: 3 };
  const booked = reserve(hotel, 0, 4, 1, 8, scale)!;
  expect(quote(booked, 1, scale)).toBe(5);
  expect(quote(booked, 0, scale)).toBe(1);
  expect(quote(booked, 0, { ...scale, value: 2 })).toBe(2);
  expect(quote(booked, 0)).toBe(2);
  expect(booked.stays[0]?.total).toBe(4);
});

it('schreibt Buchen und Aufheben als Zeile der Mitschrift', () => {
  const booked = reserve(inn, 0, 1, 3, null)!;
  expect(bookingLine(booked, booked.stays[0]!)).toBe('1 × Doppelzimmer · 3 Nächte · 6 SM');
  expect(cancelLine(booked, booked.stays[0]!)).toBe('Aufgehoben · 1 × Doppelzimmer');
});

it('ändert einen Raum, ohne die Buchungen zu verlieren, und schreibt die Originaltabelle mit', () => {
  const booked = reserve(inn, 1, 2, 1, null)!;
  const next = editRoom(booked, 1, { name: 'Schlafsaal', stock: 10, price: 4 });
  expect(next.stays).toEqual(booked.stays);
  expect(next.rooms[1]).toMatchObject({ name: 'Schlafsaal', stock: 10, price: 4, unit: 'KM' });
  expect(parseInn(next.original)?.rooms[1]).toMatchObject({ name: 'Schlafsaal', stock: 10, price: 4, unit: 'KM', suffix: ' Pro Nacht' });
  expect(editRoom(booked, 1, { name: ' ' })).toBe(booked);
  expect(editRoom(booked, 1, { stock: -1 })).toBe(booked);
});

it('erkennt die Kopfzeile einer Unterkunft und nennt kurz, was noch fehlt', () => {
  expect(looksLikeInnHead(table)).toBe(true);
  expect(looksLikeInnHead(tableOf([['Zimmer', 'Anzahl', 'Preis']], true))).toBe(true);
  expect(looksLikeInnHead(tableOf([['Name', 'Alter', 'Ort']], true))).toBe(false);
  expect(looksLikeInnHead(tableOf([['Raum', 'Bestand']], true))).toBe(false);
  expect(innProblem(table)).toBeNull();
  expect(innProblem(tableOf([['Raum', 'Bestand', 'Kosten']], true))).toBe('Es fehlt noch ein Zimmer.');
  expect(innProblem(tableOf([['Raum', 'Bestand', 'Kosten'], ['Bett', 'viele', '2 SM']], true))).toBe('Zeile 2: Bestand muss eine ganze Zahl sein.');
  expect(innProblem(tableOf([['Raum', 'Bestand', 'Kosten'], ['Bett', '2', '2 SM'], ['Suite', '1', '2,5 GM']], true))).toMatch(/^Zeile 3: Kosten wie „2 SM“/);
  expect(innProblem(tableOf([['Raum', 'Bestand', 'Kosten'], ['', '2', '2 SM']], true))).toBe('Zeile 2: Der Raum braucht einen Namen.');
  expect(innProblem(tableOf([['A', 'B'], ['C', 'D']], true))).toMatch(/^Zeile 1: Es braucht genau drei/);
});

it('beginnt eine neue Unterkunft ohne Zimmer, nur mit der Kopfzeile', () => {
  const e = emptyInn();
  expect(e.rooms).toEqual([]);
  expect(e.stays).toEqual([]);
  expect(e.original.content).toHaveLength(1);
  expect(looksLikeInnHead(e.original)).toBe(true);
  expect(innProblem(e.original)).toBe('Es fehlt noch ein Zimmer.');
});

it('hängt Zimmer an und hält die Originaltabelle passend', () => {
  const one = addRoom(emptyInn(), { name: ' Doppelzimmer ', stock: 3, price: 2, unit: 'SM', suffix: ' pro Nacht' })!;
  const two = addRoom(one, { name: 'Schlafsaal', stock: 10, price: 5, unit: 'KM', suffix: '' })!;
  expect(two.rooms.map((r) => [r.name, r.stock, r.price, r.unit, r.seats])).toEqual([
    ['Doppelzimmer', 3, 2, 'SM', 2],
    ['Schlafsaal', 10, 5, 'KM', 1],
  ]);
  // Die Tabelle ergibt wieder genau diese Unterkunft – „Wieder als Tabelle“ verliert nichts.
  expect(parseInn(two.original)?.rooms).toEqual(two.rooms);
  expect(reserve(two, 1, 2, 1, null)?.stays[0]?.total).toBe(10);
});

it('nimmt kein Zimmer ohne Namen, Einheit oder mit Unsinn als Zahl', () => {
  const e = emptyInn();
  expect(addRoom(e, { name: ' ', stock: 1, price: 1, unit: 'SM', suffix: '' })).toBeNull();
  expect(addRoom(e, { name: 'A', stock: 1, price: 1, unit: '', suffix: '' })).toBeNull();
  expect(addRoom(e, { name: 'A', stock: 1.5, price: 1, unit: 'SM', suffix: '' })).toBeNull();
  expect(addRoom(e, { name: 'A', stock: 1, price: NaN, unit: 'SM', suffix: '' })).toBeNull();
});

it('prüft ein neues Zimmer wie eine Tabellenzeile', () => {
  expect(parseNewRoom(' Suite ', ' 2 ', '3 GM pro Nacht')).toEqual({ room: { name: 'Suite', stock: 2, price: 3, unit: 'GM', suffix: ' pro Nacht' } });
  expect(parseNewRoom('', '1', '1 SM')).toEqual({ problem: 'Der Raum braucht einen Namen.' });
  expect('problem' in parseNewRoom('A', 'zwei', '1 SM')).toBe(true);
  expect('problem' in parseNewRoom('A', '1', '2,5 GM')).toBe(true);
});

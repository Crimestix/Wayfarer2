import { expect, it } from 'vitest';
import { bookingLine, cancelLine, editRoom, innTableIndex, parseCost, parseInn, quote, remaining, reserve } from './rooms';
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

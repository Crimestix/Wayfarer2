import { describe, expect, it } from 'vitest';
import { entryBody, entryChipIds, entryHeadline, entryKindLabel, entryPlainLine, promiseState, relativeDue } from './logLine';
import { addClockFull, addEventStart, addNote, addPlace, addTime, addTravel, editEntry, EMPTY_LOG, type LogEntry, type SessionLog } from './sessionLog';

// Erfundene Welt: Seiten heißen „Ort a“, „Person b“, „Person c“.
let n = 0;
const stamp = (time = 100) => ({ id: `l${++n}`, time, at: 0 });
const last = (log: SessionLog): LogEntry => log.entries[log.entries.length - 1] as LogEntry;
const alive = (id: string) => id !== 'fort';
const titleOf = (id: string) => (id === 'fort' ? null : id === 'a' ? 'Ort a' : `Person ${id}`);
const refB = { pageId: 'b', label: 'Person b' };
const refC = { pageId: 'c', label: 'Person c' };
const note = (text: string, more: Parameters<typeof addNote>[4] = {}) => last(addNote(EMPTY_LOG, stamp(), text, null, more));

describe('Art und Kopfzeile', () => {
  it('nennt die Art – bei einer Notiz nichts', () => {
    expect(entryKindLabel(note('Es regnet'))).toBe('');
    expect(entryKindLabel(note('Zusage', { mark: 'promise' }))).toBe('Abmachung');
    expect(entryKindLabel(last(addTime(EMPTY_LOG, stamp(), 10)))).toBe('Zeit');
    expect(entryKindLabel(last(addTravel(EMPTY_LOG, stamp(), 10, null)))).toBe('Ortswechsel');
    expect(entryKindLabel(last(addPlace(EMPTY_LOG, stamp(), null)))).toBe('Ortswechsel');
    expect(entryKindLabel(last(addClockFull(EMPTY_LOG, stamp(), { id: 'u', name: 'Alarm' }, true)))).toBe('Uhr');
    expect(entryKindLabel(last(addEventStart(EMPTY_LOG, stamp(), { id: 'e', title: 'Markt', pageId: null })))).toBe('Ereignis');
  });

  it('baut die Kopfzeile aus den Seiten, die die Zeile nennt', () => {
    const meeting = note('Person b und Person c am Tor', { mark: 'meeting', refs: [refB, refC] });
    expect(entryHeadline(meeting, alive)).toEqual({ before: 'Begegnung mit', pageIds: ['b', 'c'], after: '', event: false });
    expect(entryChipIds(meeting, entryHeadline(meeting, alive))).toEqual([]);
    expect(entryHeadline(note('Niemand da', { mark: 'meeting' }), alive)).toBeNull();
    expect(entryHeadline(note('Hart', { mark: 'fight' }), alive)).toMatchObject({ before: 'Kampf', pageIds: [] });
    expect(entryHeadline(note('Person b fällt', { mark: 'fight', refs: [refB] }), alive)).toMatchObject({ before: 'Kampf gegen', pageIds: ['b'] });
    const quote = note('Person b: Nie wieder, Person c', { mark: 'quote', refs: [refB, refC] });
    expect(entryHeadline(quote, alive)).toMatchObject({ before: '', pageIds: ['b'], after: 'sagte' });
    // Wer nicht in der Kopfzeile steht, bleibt als Marke unter der Zeile.
    expect(entryChipIds(quote, entryHeadline(quote, alive))).toEqual(['c']);
    expect(entryHeadline(note('Person b will fort', { mark: 'wish', refs: [refB] }), alive)).toMatchObject({ before: 'Wunsch von', pageIds: ['b'] });
    expect(entryHeadline(note('Person b weiß es', { mark: 'knowledge', refs: [refB] }), alive)).toMatchObject({ pageIds: ['b'], after: 'erfährt' });
    expect(entryHeadline(note('Person b', { mark: 'discovery', refs: [refB] }), alive)).toMatchObject({ before: 'Entdeckt:', pageIds: ['b'] });
    // Arten ohne Kopfzeile, Notizen, und Seiten, die es nicht mehr gibt.
    expect(entryHeadline(note('Person b verspricht', { mark: 'promise', refs: [refB] }), alive)).toBeNull();
    expect(entryHeadline(note('Person b', { refs: [refB] }), alive)).toBeNull();
    expect(entryHeadline(note('Person fort', { mark: 'meeting', refs: [{ pageId: 'fort', label: 'Person fort' }] }), alive)).toBeNull();
  });

  it('zeigt Zeilen, die von selbst entstanden sind, im selben Aufbau', () => {
    const travel = last(addTravel(EMPTY_LOG, stamp(), 120, { pageId: 'a', title: 'Ort a' }));
    const head = entryHeadline(travel, alive);
    expect(head).toMatchObject({ before: 'Ankunft:', pageIds: ['a'] });
    expect(entryBody(travel, head)).toBe('Reise, 2 Std.');
    expect(entryChipIds(travel, head)).toEqual([]);
    const place = last(addPlace(EMPTY_LOG, stamp(), { pageId: 'a', title: 'Ort a' }));
    expect(entryHeadline(place, alive)).toMatchObject({ before: 'Ankunft:', pageIds: ['a'] });
    expect(entryBody(place, entryHeadline(place, alive))).toBe('');
    const open = last(addPlace(EMPTY_LOG, stamp(), null));
    expect(entryHeadline(open, alive)).toBeNull();
    expect(entryBody(open, null)).toBe('Aufenthaltsort offen');
    const event = last(addEventStart(EMPTY_LOG, stamp(), { id: 'e', title: 'Markt', pageId: 'a' }));
    expect(entryHeadline(event, alive)).toEqual({ before: 'Markt', pageIds: [], after: '', event: true });
    expect(entryBody(event, entryHeadline(event, alive))).toBe('');
    expect(entryChipIds(event, entryHeadline(event, alive))).toEqual(['a']);
    const time = last(addTime(EMPTY_LOG, stamp(), 480, 'Lange Rast'));
    expect(entryHeadline(time, alive)).toBeNull();
    expect(entryBody(time, null)).toBe('Lange Rast, 8 Std. vergangen');
  });

  it('lässt stehen, was der Spielleiter selbst geschrieben hat', () => {
    const log = addTravel(EMPTY_LOG, { id: 't', time: 1, at: 0 }, 120, { pageId: 'a', title: 'Ort a' });
    const edited = last(editEntry(log, 't', 'Durch den Sturm nach Ort a'));
    expect(entryBody(edited, entryHeadline(edited, alive))).toBe('Durch den Sturm nach Ort a');
    const ev = addEventStart(EMPTY_LOG, { id: 'e', time: 1, at: 0 }, { id: 'e', title: 'Markt', pageId: null });
    const changed = last(editEntry(ev, 'e', 'Der Markt fällt aus'));
    expect(entryHeadline(changed, alive)).toBeNull();
    expect(entryBody(changed, null)).toBe('Der Markt fällt aus');
    // Ein Zitat steht in Anführungszeichen – außer es bringt sie schon mit.
    expect(entryBody(note('Nie wieder', { mark: 'quote' }), null)).toBe('„Nie wieder“');
    expect(entryBody(note('„Nie wieder“', { mark: 'quote' }), null)).toBe('„Nie wieder“');
    // Zurückgenommenes hat keine Kopfzeile mehr.
    expect(entryHeadline({ ...edited, undone: true }, alive)).toBeNull();
  });

  it('schreibt eine Zeile in einem Satz', () => {
    expect(entryPlainLine(note('Am Tor', { mark: 'meeting' }), titleOf)).toBe('Am Tor');
    const both = note('Person b und Person c am Tor', { mark: 'meeting', refs: [refB, refC] });
    expect(entryPlainLine(both, titleOf)).toBe('Begegnung mit Person b, Person c · Person b und Person c am Tor');
    expect(entryPlainLine(last(addPlace(EMPTY_LOG, stamp(), { pageId: 'a', title: 'Ort a' })), titleOf)).toBe('Ankunft: Ort a');
    expect(entryPlainLine(last(addTravel(EMPTY_LOG, stamp(), 60, { pageId: 'fort', title: 'Ort fort' })), titleOf)).toBe('Reise nach Ort fort, 1 Std.');
  });
});

describe('Stand einer Abmachung', () => {
  const dateOf = (time: number) => `Tag ${Math.floor(time / 1440) + 1}`;

  it('nennt Frist und Abstand, und ob sie vorbei ist', () => {
    const now = 10 * 1440 + 600;
    expect(promiseState({ status: 'open', due: null }, now, dateOf)).toEqual({ text: 'Offen, ohne Frist', overdue: false });
    expect(promiseState({ status: 'open', due: 13 * 1440 + 1439 }, now, dateOf)).toEqual({ text: 'Frist: Tag 14 (in 3 Tagen)', overdue: false });
    expect(promiseState({ status: 'open', due: 10 * 1440 + 1439 }, now, dateOf)).toEqual({ text: 'Frist: Tag 11 (heute)', overdue: false });
    expect(promiseState({ status: 'open', due: 9 * 1440 + 1439 }, now, dateOf)).toEqual({ text: 'Frist: Tag 10 (gestern)', overdue: true });
    expect(promiseState({ status: 'yes', due: 1 }, now, dateOf)).toEqual({ text: 'Erledigt', overdue: false });
    expect(promiseState({ status: 'no', due: null }, now, dateOf)).toEqual({ text: 'Gescheitert', overdue: false });
    expect([1, -2, 5].map(relativeDue)).toEqual(['morgen', 'vor 2 Tagen', 'in 5 Tagen']);
  });
});

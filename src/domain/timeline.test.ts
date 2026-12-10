import { describe, expect, it } from 'vitest';
import { MINUTES_PER_DAY, newCalendar, type CalendarDef } from './calendar';
import { lineHaystack } from './chronicle';
import { addNote, addPastNote, addTime, addTravel, EMPTY_LOG, setEntryDue, setEntryStatus, type LogEntry, type SessionLog } from './sessionLog';
import { addPastSession, endSession, retitleSession, sessionSpans, startSession } from './sessions';
import {
  backfillTimeProblem, chronicleSorted, EMPTY_FILTER, entryCountText, filterEntries, formatRealDate, formatWorldRange, isFilterActive, mentionCounts, parseRealDate, realDateInput,
  relativeDay, rowsUntil, sanitizeFilter, sessionAt, sessionBackfillTime, sessionForTime, sessionMarkers, sessionSummaryText, spanRange, timeDraftOf, timeOfDraft, timelineRows,
  worldDate, worldDateTime, type ChronicleFilter, type TimelineRow,
} from './timeline';

// Erfundene Welt: Seiten heißen „Ort a“, „Person b“; ein Kalender mit zwölf Monaten zu 30 Tagen.
const DAY = MINUTES_PER_DAY;
let n = 0;
const stamp = (time: number, placeId: string | null = null) => ({ id: `t${++n}`, time, at: 0, placeId });
const cal: CalendarDef = { ...newCalendar(), eras: [{ id: 'e', label: 'NZ', offset: 0 }] };
const titleOf = (id: string) => (id === 'a' ? 'Ort a' : id === 'b' ? 'Person b' : id === 'c' ? 'Ort c' : null);

/** Eine lose Zeile, Session 1 (Tag 1, beendet) mit vier Zeilen, Session 2 (Tag 3, läuft) mit einer. */
function sample(): SessionLog {
  let log = addNote(EMPTY_LOG, stamp(100), 'Zeile vor allem');
  log = startSession(log, { id: 's1', now: 200, realDate: '2031-03-05' });
  log = addNote(log, stamp(210, 'a'), 'Die Gruppe trifft Person b', null, { mark: 'meeting', refs: [{ pageId: 'b', label: 'Person b' }] });
  log = addTime(log, stamp(270), 60);
  log = addNote(log, stamp(280, 'c'), 'Person b verspricht ein Boot', null, { mark: 'promise', refs: [{ pageId: 'b', label: 'Person b' }] });
  log = addTravel(log, stamp(300), 20, { pageId: 'a', title: 'Ort a' });
  log = endSession(log, 300);
  log = startSession(log, { id: 's2', now: 2 * DAY + 60, realDate: '2031-03-12' });
  log = addNote(log, stamp(2 * DAY + 90, 'a'), 'Es regnet');
  return log;
}

const ctxOf = (log: SessionLog, placeIds: ReadonlySet<string> | null = null) => {
  const hay = new Map(log.entries.map((e) => [e.id, lineHaystack(e, titleOf)]));
  return { haystackOf: (e: LogEntry) => hay.get(e.id) ?? '', placeIds };
};
const f = (change: Partial<ChronicleFilter>): ChronicleFilter => ({ ...EMPTY_FILTER, ...change });
const texts = (entries: LogEntry[]) => entries.map((e) => e.text);
const shape = (rows: TimelineRow[]) => rows.map((r) => (r.type === 'day' ? `Tag ${r.day} (${r.count})` : r.type === 'marker' ? `S${r.session.number} ${r.edge}${r.dated ? ' datiert' : ''}` : r.entry.text));

describe('Reihenfolge und Filter', () => {
  it('ordnet nach Weltzeit und behält bei gleicher Zeit die Reihenfolge des Festhaltens', () => {
    let log = addNote(EMPTY_LOG, stamp(500), 'spät');
    log = addNote(log, stamp(100), 'früh, erste');
    log = addNote(log, stamp(100), 'früh, zweite');
    expect(texts(chronicleSorted(log))).toEqual(['früh, erste', 'früh, zweite', 'spät']);
  });

  it('erkennt, ob ein Filter gesetzt ist', () => {
    expect(isFilterActive(EMPTY_FILTER)).toBe(false);
    expect(isFilterActive(f({ query: '  ' }))).toBe(false);
    for (const change of [{ query: 'x' }, { keys: ['note' as const] }, { session: 'none' }, { pageId: 'b' }, { placeId: 'a' }, { openPromisesOnly: true }]) expect(isFilterActive(f(change))).toBe(true);
  });

  it('filtert nach Art, Session, Seite, Ort, Suchwort und offenen Abmachungen', () => {
    const log = sample();
    const all = chronicleSorted(log);
    const ctx = ctxOf(log);
    expect(filterEntries(all, EMPTY_FILTER, ctx)).toHaveLength(6);
    expect(texts(filterEntries(all, f({ keys: ['meeting', 'move'] }), ctx))).toEqual(['Die Gruppe trifft Person b', 'Reise nach Ort a, 20 Min.']);
    expect(texts(filterEntries(all, f({ session: 'none' }), ctx))).toEqual(['Zeile vor allem']);
    expect(filterEntries(all, f({ session: 's1' }), ctx)).toHaveLength(4);
    expect(texts(filterEntries(all, f({ session: 's2' }), ctx))).toEqual(['Es regnet']);
    expect(filterEntries(all, f({ pageId: 'b' }), ctx)).toHaveLength(2);
    expect(texts(filterEntries(all, f({ query: 'BOOT person' }), ctx))).toEqual(['Person b verspricht ein Boot']);
    expect(filterEntries(all, f({ query: 'boot pferd' }), ctx)).toEqual([]);
    expect(texts(filterEntries(all, f({ openPromisesOnly: true }), ctx))).toEqual(['Person b verspricht ein Boot']);
    const done = setEntryStatus(log, all[3]!.id, 'yes');
    expect(filterEntries(chronicleSorted(done), f({ openPromisesOnly: true }), ctxOf(done))).toEqual([]);
  });

  it('zeigt beim Ort auch, was an Orten darunter geschah oder sie nennt', () => {
    const log = sample();
    const all = chronicleSorted(log);
    // Ort a allein: die Begegnung dort, die Reise dorthin, der Regen.
    expect(texts(filterEntries(all, f({ placeId: 'a' }), ctxOf(log)))).toEqual(['Die Gruppe trifft Person b', 'Reise nach Ort a, 20 Min.', 'Es regnet']);
    // Ort c liegt unter Ort a: seine Zeile kommt dazu.
    expect(filterEntries(all, f({ placeId: 'a' }), ctxOf(log, new Set(['a', 'c'])))).toHaveLength(4);
  });

  it('nimmt Filter zurück, deren Session oder Seite es nicht mehr gibt', () => {
    const log = sample();
    const exists = (id: string) => id === 'a';
    const kept = f({ session: 's1', pageId: 'a' });
    expect(sanitizeFilter(log, kept, exists)).toBe(kept);
    expect(sanitizeFilter(log, f({ session: 'weg', pageId: 'b', placeId: 'x', query: 'q' }), exists)).toEqual(f({ query: 'q' }));
    expect(sanitizeFilter(log, f({ session: 'none' }), exists).session).toBe('none');
  });

  it('zählt, welche Seiten am häufigsten genannt sind', () => {
    const log = sample();
    expect(mentionCounts(log.entries)).toEqual([{ id: 'b', count: 2 }, { id: 'a', count: 1 }]);
    expect(mentionCounts(log.entries, 1)).toEqual([{ id: 'b', count: 2 }]);
  });
});

describe('Zeitstrahl', () => {
  it('setzt Tagesüberschriften und umschließt die Zeilen jeder Session mit Beginn und Ende', () => {
    const log = sample();
    const rows = timelineRows(chronicleSorted(log), sessionMarkers(sessionSpans(log)), false);
    expect(shape(rows)).toEqual([
      'Tag 0 (5)',
      'Zeile vor allem',
      'S1 start',
      'Die Gruppe trifft Person b',
      '1 Std. vergangen',
      'Person b verspricht ein Boot',
      'Reise nach Ort a, 20 Min.',
      'S1 end',
      'S2 start',
      'Tag 2 (1)',
      'Es regnet',
    ]);
    // Session 2 läuft: sie hat kein Ende.
    expect(rows.filter((r) => r.type === 'marker')).toHaveLength(3);
  });

  it('kehrt die Reihenfolge um, ohne Überschriften von ihren Zeilen zu trennen', () => {
    const log = sample();
    const rows = shape(timelineRows(chronicleSorted(log), sessionMarkers(sessionSpans(log)), true));
    expect(rows.slice(0, 5)).toEqual(['Tag 2 (1)', 'Es regnet', 'S2 start', 'S1 end', 'Tag 0 (5)']);
    expect(rows[rows.length - 1]).toBe('Zeile vor allem');
  });

  it('schreibt einer Grenze ein Datum dazu, wenn sie nicht bei Zeilen ihres Tages steht', () => {
    let log = startSession(EMPTY_LOG, { id: 's1', now: 100, realDate: '' });
    log = addNote(log, stamp(120), 'am ersten Tag');
    log = endSession(log, 5 * DAY);
    const rows = timelineRows(chronicleSorted(log), sessionMarkers(sessionSpans(log)), false);
    expect(shape(rows)).toEqual(['S1 start', 'Tag 0 (1)', 'am ersten Tag', 'S1 end datiert']);
  });

  it('zeigt bei gesetztem Filter nur Grenzen von Sessions, von denen etwas zu sehen ist', () => {
    const log = sample();
    const spans = sessionSpans(log);
    expect(sessionMarkers(spans, new Set(['s2'])).map((m) => `${m.session.id} ${m.edge}`)).toEqual(['s2 start']);
    expect(sessionMarkers(spans, new Set())).toEqual([]);
  });

  it('stellt Zeilen ohne Session am selben Zeitpunkt vor den Beginn der Session', () => {
    let log = addNote(EMPTY_LOG, stamp(200), 'davor');
    log = startSession(log, { id: 's1', now: 200, realDate: '' });
    log = addNote(log, stamp(200), 'darin');
    const rows = timelineRows(chronicleSorted(log), sessionMarkers(sessionSpans(log)), false);
    expect(shape(rows)).toEqual(['Tag 0 (2)', 'davor', 'S1 start', 'darin']);
  });

  it('findet, wie weit geladen werden muss, damit ein Eintrag dabei ist', () => {
    const log = sample();
    const rows = timelineRows(chronicleSorted(log), [], false);
    expect(rowsUntil(rows, log.entries[0]!.id)).toBe(2);
    expect(rowsUntil(rows, log.entries[5]!.id)).toBe(rows.length);
    expect(rowsUntil(rows, 'gibt-es-nicht')).toBe(0);
  });

  it('nennt den Abstand eines Tages zu heute', () => {
    expect([0, -1, 1, -2, -5, 4].map((d) => relativeDay(10, 10 + d))).toEqual(['heute', 'gestern', 'morgen', 'vorgestern', 'vor 5 Tagen', 'in 4 Tagen']);
  });
});

describe('Weltzeit und echtes Datum in Worten', () => {
  it('schreibt Datum und Zeitraum so knapp wie möglich', () => {
    expect(worldDate(cal, 0)).toBe('1. Monat 1 1 NZ');
    expect(worldDateTime(cal, 16 * DAY + 13 * 60 + 5)).toBe('17. Monat 1 1 NZ, 13:05');
    expect(formatWorldRange(cal, 600, 600)).toBe('1. Monat 1 1 NZ, 10:00');
    expect(formatWorldRange(cal, 600, 720)).toBe('1. Monat 1 1 NZ, 10:00–12:00');
    expect(formatWorldRange(cal, 7 * DAY, 16 * DAY)).toBe('8.–17. Monat 1 1 NZ');
    expect(formatWorldRange(cal, 7 * DAY, 40 * DAY)).toBe('8. Monat 1 – 11. Monat 2 1 NZ');
    expect(formatWorldRange(cal, 7 * DAY, 400 * DAY)).toBe('8. Monat 1 1 NZ – 11. Monat 2 2 NZ');
  });

  it('kommt ohne Kalender mit Tagen seit Beginn aus', () => {
    expect(worldDate(null, 2 * DAY + 5)).toBe('Tag 3');
    expect(formatWorldRange(null, 600, 720)).toBe('Tag 1, 10:00–12:00');
    expect(formatWorldRange(null, 0, 3 * DAY)).toBe('Tag 1 – Tag 4');
  });

  it('nennt die Weltzeit einer Session – „seit“, solange sie läuft', () => {
    const [one, two] = sessionSpans(sample());
    expect(spanRange(cal, one!)).toBe('1. Monat 1 1 NZ, 03:20–05:00');
    expect(spanRange(cal, two!)).toBe('seit 3. Monat 1 1 NZ, 01:00');
  });

  it('liest und schreibt das echte Datum deutsch', () => {
    expect(formatRealDate('2031-03-05')).toBe('Mi., 5. März 2031');
    expect(formatRealDate('2031-03-05', 'long')).toBe('Mittwoch, 5. März 2031');
    expect(formatRealDate('unsinn')).toBe('unsinn');
    expect(realDateInput('2031-03-05')).toBe('05.03.2031');
    expect(realDateInput('')).toBe('');
    expect(parseRealDate('5.3.2031')).toBe('2031-03-05');
    expect(parseRealDate('05.03.31')).toBe('2031-03-05');
    expect(parseRealDate('2031-3-5')).toBe('2031-03-05');
    expect(parseRealDate('  ')).toBe('');
    expect(parseRealDate('31.2.2031')).toBeNull();
    expect(parseRealDate('morgen')).toBeNull();
  });

  it('zählt Einträge in Worten', () => {
    expect([0, 1, 2, 1500].map(entryCountText)).toEqual(['0 Einträge', '1 Eintrag', '2 Einträge', '1.500 Einträge']);
  });
});

describe('Zeitpunkt eingeben', () => {
  it('füllt die Felder aus einer Weltzeit und liest sie zurück', () => {
    const time = 45 * DAY + 9 * 60 + 7;
    const draft = timeDraftOf(cal, time);
    expect(draft).toEqual({ day: '16', month: 1, year: '1', hour: '09', minute: '07' });
    expect(timeOfDraft(cal, draft)).toBe(time);
  });

  it('rechnet das Jahr der Hauptzeitrechnung um', () => {
    const shifted: CalendarDef = { ...cal, eras: [{ id: 'e', label: 'NZ', offset: -700 }] };
    const draft = timeDraftOf(shifted, 0);
    expect(draft.year).toBe('701');
    expect(timeOfDraft(shifted, draft)).toBe(0);
    expect(timeOfDraft(shifted, { ...draft, year: '700' })).toBeNull();
  });

  it('weist ab, was es im Kalender nicht gibt', () => {
    const ok = timeDraftOf(cal, 0);
    expect(timeOfDraft(cal, { ...ok, day: '31' })).toBeNull();
    expect(timeOfDraft(cal, { ...ok, day: '0' })).toBeNull();
    expect(timeOfDraft(cal, { ...ok, day: '' })).toBeNull();
    expect(timeOfDraft(cal, { ...ok, day: '1.5' })).toBeNull();
    expect(timeOfDraft(cal, { ...ok, hour: '24' })).toBeNull();
    expect(timeOfDraft(cal, { ...ok, minute: '60' })).toBeNull();
    expect(timeOfDraft(cal, { ...ok, month: 12 })).toBeNull();
    expect(timeOfDraft(cal, { ...ok, year: '0' })).toBeNull();
  });

  it('kommt ohne Kalender mit Tag und Uhrzeit aus', () => {
    const draft = timeDraftOf(null, 2 * DAY + 61);
    expect(draft).toEqual({ day: '3', month: 0, year: '', hour: '01', minute: '01' });
    expect(timeOfDraft(null, draft)).toBe(2 * DAY + 61);
  });

  it('lässt beim Nachtragen nichts in der Zukunft zu', () => {
    expect(backfillTimeProblem(null, 100)).toBe('Dieses Datum gibt es im Kalender nicht.');
    expect(backfillTimeProblem(101, 100)).toContain('Zukunft');
    expect(backfillTimeProblem(100, 100)).toBe('');
    expect(backfillTimeProblem(5, 100)).toBe('');
  });
});

describe('Nachtragen', () => {
  it('findet die Session, in deren Weltzeit ein Zeitpunkt fällt', () => {
    const log = sample();
    const now = 2 * DAY + 200;
    expect(sessionAt(log, 250, now)?.id).toBe('s1');
    expect(sessionAt(log, 150, now)).toBeNull();
    expect(sessionAt(log, DAY, now)).toBeNull();
    expect(sessionAt(log, 2 * DAY + 100, now)?.id).toBe('s2');
    // Jetzt zählt die laufende – auch wenn keine läuft, dann keine.
    expect(sessionForTime(log, now, now)).toBe('s2');
    expect(sessionForTime(endSession(log, now), now, now)).toBeNull();
    expect(sessionForTime(log, 250, now)).toBe('s1');
  });

  it('schlägt als Zeitpunkt das Ende der Session vor, bei der laufenden jetzt', () => {
    const log = sample();
    const now = 2 * DAY + 200;
    expect(sessionBackfillTime(log, 's1', now)).toBe(300);
    expect(sessionBackfillTime(log, 's2', now)).toBe(now);
    expect(sessionBackfillTime(log, 'gibt-es-nicht', now)).toBe(now);
  });

  it('stellt eine nachgetragene Zeile an ihre Stelle in der Zeit und stempelt nie von selbst die laufende Session', () => {
    const log = sample();
    const next = addPastNote(log, stamp(275), 'Nachgetragen', { mark: 'rumor', sessionId: 's1' });
    expect(next.entries.map((e) => e.time)).toEqual([100, 210, 270, 275, 280, 300, 2 * DAY + 90]);
    expect(next.entries[3]).toMatchObject({ text: 'Nachgetragen', kind: 'note', mark: 'rumor', status: 'open', sessionId: 's1', auto: false });
    // Ohne Session bleibt sie ohne – auch wenn gerade eine läuft.
    expect(addPastNote(log, stamp(50), 'Ganz früh', { sessionId: null }).entries[0]).toMatchObject({ text: 'Ganz früh', sessionId: null });
    // Eine Session, die es nicht gibt, wird nicht gestempelt; leerer Text schreibt nichts.
    expect(addPastNote(log, stamp(50), 'x', { sessionId: 'weg' }).entries[0]?.sessionId).toBeNull();
    expect(addPastNote(log, stamp(50), '   ', { sessionId: null })).toBe(log);
  });

  it('ordnet einer nachgetragenen Session die losen Zeilen ihres Zeitraums zu', () => {
    const log = sample();
    const next = addPastSession(log, { id: 's0', number: 0, startAt: 50, endAt: 150 }, 3 * DAY);
    expect(next.entries[0]?.sessionId).toBe('s0');
    expect(sessionSpans(next)[0]).toMatchObject({ from: 50, to: 150, entryCount: 1, running: false });
  });
});

describe('Zusammenfassung einer Session', () => {
  const ctx = { cal, now: 3 * DAY, titleOf };

  it('schreibt Name, Spielabend, Weltzeit, die Zeilen Tag für Tag und die offenen Abmachungen', () => {
    let log = retitleSession(sample(), 's1', 'Das Boot');
    log = setEntryDue(log, log.entries[3]!.id, 4 * DAY);
    expect(sessionSummaryText(log, 's1', ctx)).toBe(
      [
        'Session 1 – Das Boot',
        'Spielabend: Mittwoch, 5. März 2031',
        'Weltzeit: 1. Monat 1 1 NZ, 03:20–05:00 (1 Std. 40 Min.)',
        '',
        'Tag 1, 1. Monat 1 1 NZ',
        '03:30  Begegnung mit Person b · Die Gruppe trifft Person b',
        '04:30  1 Std. vergangen',
        '04:40  Abmachung: Person b verspricht ein Boot (offen, Frist: 5. Monat 1 1 NZ)',
        '05:00  Ankunft: Ort a · Reise, 20 Min.',
        '',
        'Offene Abmachungen',
        '- Person b verspricht ein Boot (Frist: 5. Monat 1 1 NZ)',
        '',
      ].join('\n'),
    );
  });

  it('nennt den Stand einer abgehakten Abmachung und lässt die Liste der offenen dann weg', () => {
    const log = sample();
    const text = sessionSummaryText(setEntryStatus(log, log.entries[3]!.id, 'no'), 's1', ctx);
    expect(text).toContain('Abmachung: Person b verspricht ein Boot (gescheitert)');
    expect(text).not.toContain('Offene Abmachungen');
  });

  it('sagt es, wenn eine laufende Session noch leer ist, und kennt keine fremde Session', () => {
    const log = startSession(EMPTY_LOG, { id: 's', now: 600, realDate: '' });
    expect(sessionSummaryText(log, 's', { ...ctx, now: 720 })).toBe(
      ['Session 1', 'Weltzeit: seit 1. Monat 1 1 NZ, 10:00 (läuft noch, bisher 2 Std.)', '', 'In dieser Session wurde nichts festgehalten.', ''].join('\n'),
    );
    expect(sessionSummaryText(log, 'gibt-es-nicht', ctx)).toBe('');
  });
});

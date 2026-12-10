import { describe, expect, it } from 'vitest';
import { addNote, addTime, EMPTY_LOG, type SessionLog } from './sessionLog';
import {
  addPastSession, dayWord, deleteSession, endSession, groupByDay, journal, pastSessionProblem, realDateText, redateSession, resumableSessionId, resumeSession, retitleSession,
  runningSession, sessionBefore, sessionLabel, sessionSpans, sessionsSorted, sessionTitle, spanDuration, startSession, suggestPastSession,
} from './sessions';

// Erfundene Welt, erfundene Abende.
let n = 0;
const stamp = (time: number) => ({ id: `s${++n}`, time, at: 0 });
const begin = (log: SessionLog, id: string, now: number) => startSession(log, { id, now, realDate: '2031-03-05' });

describe('Session beginnen und beenden', () => {
  it('beginnt mit der nächsten Nummer, leerem Titel, dem Datum von heute und der Weltzeit von jetzt', () => {
    const log = begin(EMPTY_LOG, 'a', 500);
    expect(log.sessions).toEqual([{ id: 'a', number: 1, title: '', realDate: '2031-03-05', startAt: 500, endAt: null }]);
    expect(log.runningId).toBe('a');
    expect(runningSession(log)?.number).toBe(1);
    // Dieselbe Kennung zweimal: nichts geschieht.
    expect(begin(log, 'a', 900)).toBe(log);
  });

  it('beendet eine laufende, bevor die nächste beginnt', () => {
    const log = begin(begin(EMPTY_LOG, 'a', 500), 'b', 800);
    expect(log.sessions.map((s) => [s.id, s.number, s.endAt])).toEqual([['a', 1, 800], ['b', 2, null]]);
    expect(log.runningId).toBe('b');
  });

  it('beendet mit der Weltzeit von jetzt – nie vor dem Beginn', () => {
    const log = begin(EMPTY_LOG, 'a', 500);
    const ended = endSession(log, 740);
    expect(ended.sessions[0]).toMatchObject({ endAt: 740 });
    expect(ended.runningId).toBeNull();
    expect(endSession(ended, 900)).toBe(ended);
    // Die Weltzeit wurde inzwischen zurückgestellt.
    expect(endSession(log, 100).sessions[0]?.endAt).toBe(500);
  });

  it('setzt die jüngste fort, solange keine läuft', () => {
    let log = endSession(begin(endSession(begin(EMPTY_LOG, 'a', 100), 200), 'b', 300), 400);
    expect(resumableSessionId(log)).toBe('b');
    log = resumeSession(log, 'b', 450);
    expect(log.runningId).toBe('b');
    expect(log.sessions.find((s) => s.id === 'b')?.endAt).toBeNull();
    expect(resumableSessionId(log)).toBeNull();
    expect(resumeSession(log, 'b', 500)).toBe(log);
    expect(resumeSession(log, 'fehlt', 500)).toBe(log);
    // Eine andere fortsetzen beendet die laufende.
    const back = resumeSession(log, 'a', 600);
    expect(back.runningId).toBe('a');
    expect(back.sessions.find((s) => s.id === 'b')?.endAt).toBe(600);
    expect(resumableSessionId(EMPTY_LOG)).toBeNull();
  });

  it('nimmt beim Fortsetzen mit, was seit dem Beenden ohne Session festgehalten wurde', () => {
    let log = begin(EMPTY_LOG, 'a', 100);
    log = addNote(log, stamp(100), 'eins');
    log = endSession(log, 120);
    log = addTime(log, stamp(180), 60);
    log = addNote(log, stamp(180), 'zwei');
    expect(log.entries.map((e) => e.sessionId)).toEqual(['a', null, null]);
    const back = resumeSession(log, 'a', 180);
    expect(back.entries.map((e) => e.sessionId)).toEqual(['a', 'a', 'a']);
    expect(journal(back).entries.map((e) => e.text)).toEqual(['zwei', '1 Std. vergangen', 'eins']);
    expect(sessionSpans(back)[0]?.entryCount).toBe(3);
  });

  it('lässt beim Fortsetzen stehen, was vor dem Ende lag oder in die Zeit einer späteren Session fällt', () => {
    let log = addNote(EMPTY_LOG, stamp(50), 'vorher');
    log = endSession(addNote(begin(log, 'a', 100), stamp(110), 'in a'), 200);
    log = addNote(log, stamp(250), 'Lücke');
    log = endSession(addNote(begin(log, 'b', 300), stamp(310), 'in b'), 400);
    log = addNote(log, stamp(450), 'nach b');
    const back = resumeSession(log, 'a', 500);
    expect(back.entries.map((e) => [e.text, e.sessionId])).toEqual([['vorher', null], ['in a', 'a'], ['Lücke', 'a'], ['in b', 'b'], ['nach b', null]]);
    // Die jüngste fortsetzen: alles seit ihrem Ende gehört ihr.
    expect(resumeSession(log, 'b', 500).entries.map((e) => e.sessionId)).toEqual([null, 'a', null, 'b', 'b']);
    // Nie beendet (Ende unbekannt): an den Zeilen ändert sich nichts.
    const open: SessionLog = { ...log, sessions: log.sessions.map((s) => (s.id === 'b' ? { ...s, endAt: null } : s)) };
    expect(resumeSession(open, 'b', 500).entries).toBe(open.entries);
  });
});

describe('Name und Datum', () => {
  it('heißt „Session N“ oder „Session N – Titel“', () => {
    expect(sessionLabel({ number: 4, title: '' })).toBe('Session 4');
    expect(sessionLabel({ number: 4, title: ' Das Boot ' })).toBe('Session 4 – Das Boot');
    // Ein Titel, der nur die Nummer wiederholt, entfällt.
    expect(sessionLabel({ number: 4, title: 'session 4' })).toBe('Session 4');
    expect(sessionTitle({ number: 4, title: 'Session 4' })).toBe('');
  });

  it('setzt Titel und echtes Datum', () => {
    const log = begin(EMPTY_LOG, 'a', 1);
    const titled = retitleSession(log, 'a', '  Das   Boot ');
    expect(titled.sessions[0]?.title).toBe('Das Boot');
    expect(retitleSession(titled, 'a', 'Das Boot')).toBe(titled);
    expect(retitleSession(titled, 'a', ' ').sessions[0]?.title).toBe('');
    expect(retitleSession(log, 'fehlt', 'x')).toBe(log);
    expect(redateSession(log, 'a', '2031-04-01').sessions[0]?.realDate).toBe('2031-04-01');
    expect(redateSession(log, 'a', '').sessions[0]?.realDate).toBe('');
    expect(redateSession(log, 'a', '1. April')).toBe(log);
    expect(realDateText('2031-03-05')).toBe('5. 3. 2031');
    expect(realDateText('')).toBe('');
  });
});

describe('Nachtragen und Löschen', () => {
  it('schlägt eine freie Nummer vor der frühesten vor', () => {
    expect(suggestPastSession(EMPTY_LOG, 5000)).toEqual({ number: 1, startAt: 3560 });
    const log = startSession(endSession(begin(EMPTY_LOG, 'a', 2000), 2100), { id: 'b', now: 3000, realDate: '' });
    // Session 1 und 2 gibt es: der Vorschlag ist 0 – und lässt sich so anlegen.
    const first = suggestPastSession(log, 5000);
    expect(first).toEqual({ number: 0, startAt: 560 });
    expect(pastSessionProblem(log, { number: first.number, startAt: first.startAt, endAt: Math.min(5000, first.startAt + 360) }, 5000)).toBe('');
    expect(suggestPastSession(EMPTY_LOG, 100)).toEqual({ number: 1, startAt: 0 });
    // Auch 0 ist vergeben: die kleinste freie Nummer.
    const zero = addPastSession(log, { id: 'z', number: 0, startAt: 500, endAt: 600 }, 5000);
    expect(suggestPastSession(zero, 5000).number).toBe(3);
    // Beginnt mit einer höheren Nummer: die davor.
    const high: SessionLog = { ...EMPTY_LOG, sessions: [{ id: 'h', number: 12, title: '', realDate: '', startAt: 9000, endAt: 9100 }] };
    expect(suggestPastSession(high, 9500)).toEqual({ number: 11, startAt: 7560 });
    // Die Weltzeit steht vor der frühesten Session: der Beginn liegt nie nach jetzt, das Ende so nie vor dem Beginn.
    const early = suggestPastSession(high, 300);
    expect(early.startAt).toBe(300);
    expect(pastSessionProblem(high, { number: early.number, startAt: early.startAt, endAt: Math.min(300, early.startAt + 360) }, 300)).toBe('');
  });

  it('sagt, was an einer nachgetragenen Session nicht stimmt', () => {
    const log = begin(EMPTY_LOG, 'a', 2000);
    const ok = { number: 0, startAt: 100, endAt: 200 };
    expect(pastSessionProblem(log, ok, 3000)).toBe('');
    expect(pastSessionProblem(log, { ...ok, number: 1 }, 3000)).toBe('Session 1 gibt es schon.');
    expect(pastSessionProblem(log, { ...ok, number: 1.5 }, 3000)).toBe('Die Nummer ist keine ganze Zahl.');
    expect(pastSessionProblem(log, { ...ok, startAt: null }, 3000)).toBe('Der Beginn ist kein gültiges Datum.');
    expect(pastSessionProblem(log, { ...ok, endAt: null }, 3000)).toBe('Das Ende ist kein gültiges Datum.');
    expect(pastSessionProblem(log, { ...ok, endAt: 50 }, 3000)).toBe('Das Ende liegt vor dem Beginn.');
    expect(pastSessionProblem(log, { ...ok, endAt: 3001 }, 3000)).toBe('Eine nachgetragene Session endet nicht in der Zukunft.');
  });

  it('trägt eine frühere Session nach und nimmt die losen Zeilen ihres Zeitraums auf', () => {
    let log = addNote(addNote(addNote(EMPTY_LOG, stamp(100), 'davor'), stamp(150), 'mittendrin'), stamp(400), 'danach');
    log = begin(log, 'jetzt', 500);
    log = addNote(log, stamp(180), 'gehört schon der laufenden');
    const past = addPastSession(log, { id: 'alt', number: 0, title: ' Auftakt ', startAt: 120, endAt: 300 }, 600);
    expect(past.entries.map((e) => e.sessionId)).toEqual([null, 'alt', null, 'jetzt']);
    expect(past.sessions.find((s) => s.id === 'alt')).toEqual({ id: 'alt', number: 0, title: 'Auftakt', realDate: '', startAt: 120, endAt: 300 });
    // Sie läuft nicht; die laufende bleibt.
    expect(past.runningId).toBe('jetzt');
    expect(sessionsSorted(past).map((s) => s.id)).toEqual(['alt', 'jetzt']);
    // Stimmt etwas nicht, bleibt alles, wie es ist.
    expect(addPastSession(log, { id: 'x', number: 1, startAt: 120, endAt: 300 }, 600)).toBe(log);
    expect(addPastSession(past, { id: 'alt', number: 7, startAt: 1, endAt: 2 }, 600)).toBe(past);
  });

  it('löscht eine Session, ihre Zeilen bleiben ohne Session', () => {
    let log = begin(EMPTY_LOG, 'a', 100);
    log = addNote(log, stamp(110), 'eins');
    log = { ...log, recapHidden: 'a' };
    const gone = deleteSession(log, 'a');
    expect(gone.sessions).toEqual([]);
    expect(gone.entries.map((e) => [e.text, e.sessionId])).toEqual([['eins', null]]);
    expect(gone.runningId).toBeNull();
    expect(gone.recapHidden).toBeNull();
    expect(deleteSession(log, 'fehlt')).toBe(log);
    // Eine beendete löschen lässt die laufende laufen.
    const two = begin(log, 'b', 200);
    expect(deleteSession(two, 'a').runningId).toBe('b');
  });
});

describe('Umfang', () => {
  it('kennt Weltzeit, Dauer und Zahl der Zeilen jeder Session', () => {
    let log = begin(EMPTY_LOG, 'a', 100);
    log = addNote(log, stamp(90), 'früher datiert');
    log = addTime(log, stamp(400), 300);
    log = begin(log, 'b', 350);
    const spans = sessionSpans(log);
    expect(spans.map((s) => [s.session.id, s.from, s.to, s.running, s.entryCount])).toEqual([['a', 90, 400, false, 2], ['b', 350, null, true, 0]]);
    expect(spanDuration(spans[0]!, 9999)).toBe(310);
    expect(spanDuration(spans[1]!, 500)).toBe(150);
    expect(spanDuration(spans[1]!, 200)).toBe(0);
  });

  it('findet die Session vor einer Nummer', () => {
    const log = begin(begin(begin(EMPTY_LOG, 'a', 1), 'b', 2), 'c', 3);
    expect(sessionBefore(log, 3)?.id).toBe('b');
    expect(sessionBefore(deleteSession(log, 'b'), 3)?.id).toBe('a');
    expect(sessionBefore(log, 1)).toBeNull();
  });
});

describe('Mitschrift am Spieltisch', () => {
  it('zeigt die laufende Session, das Neueste zuerst, höchstens so viele wie gewünscht', () => {
    let log = addNote(EMPTY_LOG, stamp(1), 'ohne Session');
    log = begin(log, 'a', 10);
    for (let i = 0; i < 5; i++) log = addNote(log, stamp(11 + i), `Zeile ${i}`);
    const view = journal(log, 3);
    expect(view.session?.id).toBe('a');
    expect(view.entries.map((e) => e.text)).toEqual(['Zeile 4', 'Zeile 3', 'Zeile 2']);
    expect(view.total).toBe(5);
  });

  it('zeigt ohne laufende Session die letzten Zeilen des ganzen Buches', () => {
    let log = addNote(EMPTY_LOG, stamp(1), 'ohne Session');
    log = endSession(addNote(begin(log, 'a', 10), stamp(11), 'in Session'), 20);
    log = addNote(log, stamp(21), 'wieder ohne');
    const view = journal(log);
    expect(view.session).toBeNull();
    expect(view.entries.map((e) => e.text)).toEqual(['wieder ohne', 'in Session', 'ohne Session']);
    expect(journal(EMPTY_LOG)).toEqual({ session: null, entries: [], total: 0 });
  });

  it('ordnet nach Welttagen und nennt den Abstand zu heute', () => {
    expect([0, -1, 1, -5, 2].map(dayWord)).toEqual(['Heute', 'Gestern', 'Morgen', 'Vor 5 Tagen', 'In 2 Tagen']);
    const day = 1440;
    const lines = [{ time: 3 * day + 600 }, { time: 3 * day + 10 }, { time: 2 * day + 900 }, { time: 0 }];
    const groups = groupByDay(lines, 3 * day + 700);
    expect(groups.map((g) => [g.day, g.label, g.entries.length])).toEqual([[3, 'Heute', 2], [2, 'Gestern', 1], [0, 'Vor 3 Tagen', 1]]);
    expect(groupByDay([], 0)).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { advanceTo, EMPTY_WORLD, undoAdvance, type World } from './calendar';
import {
  addClockFull, addEventStart, addNote, addPlace, addTime, addTravel, clockText, editEntry, EMPTY_LOG, entryPageIds, findLabel,
  keepRefs, linesOfPage, linkEntryPage, logWorldChange, placeText, realDateOf, removeEntry, restoreEntry, reviveLog, setEntryMark, setEntryPage, setEntryStatus,
  setEntryDue, takeBackEvents, takeBackPlace, takeBackTime, textParts, timeText, travelText, unlinkEntryPage, type SessionLog,
} from './sessionLog';
import { deleteSession, endSession, startSession } from './sessions';
import { journeyRecord, startJourney, takeBackJourney } from './travel';

// Erfundene Welt: Orte heißen „Ort a“, „Ort b“.
let n = 0;
const makeId = () => `z${++n}`;
const stamp = (time: number, at = 0) => ({ id: makeId(), time, at });
const ctx = (label?: string) => ({ makeId, at: 7, titleOf: (id: string) => (id === 'fehlt' ? null : `Ort ${id}`), ...(label ? { label } : {}) });
const texts = (log: SessionLog) => log.entries.map((e) => e.text);
const world = (patch: Partial<World> = {}): World => ({ ...EMPTY_WORLD, now: 1000, ...patch });

describe('Texte', () => {
  it('sind deutsch und nennen die Dauer', () => {
    expect(timeText(20)).toBe('20 Min. vergangen');
    expect(timeText(480, 'Lange Rast')).toBe('Lange Rast, 8 Std. vergangen');
    expect(timeText(1440 + 180)).toBe('1 Tag 3 Std. vergangen');
    expect(travelText(120, 'Ort a')).toBe('Reise nach Ort a, 2 Std.');
    expect(travelText(90)).toBe('Reise, 1 Std. 30 Min.');
    expect(placeText('Ort a')).toBe('Ort der Gruppe: Ort a');
    expect(placeText(null)).toBe('Aufenthaltsort offen');
    expect(clockText(' Alarm ')).toBe('Uhr „Alarm“ ist voll');
    expect(clockText('')).toBe('Uhr „Uhr“ ist voll');
  });
});

describe('Zeilen', () => {
  it('eigene Zeile mit Weltzeit, echter Zeit und Seite', () => {
    const log = addNote(EMPTY_LOG, { id: 'a', time: 1000, at: 5 }, '  Die Wache schläft  ', 'p1');
    expect(log.entries).toEqual([
      { id: 'a', kind: 'note', text: 'Die Wache schläft', time: 1000, at: 5, pageId: 'p1', minutes: null, clockId: null, eventId: null, auto: false, edited: false, undone: false, mark: null, status: null, refs: [], pages: [], sessionId: null, placeId: null, due: null },
    ]);
    expect(addNote(log, stamp(1), '   ')).toBe(log);
    expect(EMPTY_LOG.entries).toEqual([]);
  });

  it('Zeit, Reise, Ort und Uhr', () => {
    let log = addNote(EMPTY_LOG, stamp(1000), 'Beginn');
    log = addTime(log, stamp(1020), 20);
    log = addTravel(log, stamp(1140), 120, { pageId: 'a', title: 'Ort a' });
    log = addTravel(log, stamp(1200), 60, null);
    log = addPlace(log, stamp(1200), { pageId: 'b', title: 'Ort b' });
    log = addPlace(log, stamp(1200), null);
    log = addClockFull(log, stamp(1200), { id: 'u', name: 'Alarm' }, true);
    expect(texts(log)).toEqual([
      'Beginn', '20 Min. vergangen', 'Reise nach Ort a, 2 Std.', 'Reise, 1 Std.', 'Ort der Gruppe: Ort b', 'Aufenthaltsort offen', 'Uhr „Alarm“ ist voll',
    ]);
    expect(log.entries.map((e) => e.kind)).toEqual(['note', 'time', 'travel', 'travel', 'place', 'place', 'clock']);
    expect(log.entries[1]).toMatchObject({ minutes: 20, auto: true, time: 1020 });
    expect(log.entries[2]).toMatchObject({ minutes: 120, pageId: 'a', auto: true });
    expect(log.entries[4]).toMatchObject({ pageId: 'b', auto: false });
    expect(log.entries[6]).toMatchObject({ clockId: 'u', auto: true });
    expect(addTime(log, stamp(1200), 0)).toBe(log);
  });

  it('bearbeiten, Seite setzen, löschen', () => {
    let log = addNote(addNote(EMPTY_LOG, { id: 'a', time: 1, at: 1 }, 'eins'), { id: 'b', time: 2, at: 2 }, 'zwei');
    log = editEntry(log, 'a', ' anders ');
    expect(log.entries[0]).toMatchObject({ text: 'anders', edited: true });
    expect(editEntry(log, 'a', '  ')).toBe(log);
    expect(editEntry(log, 'a', 'anders')).toBe(log);
    expect(editEntry(log, 'x', 'neu')).toBe(log);
    log = setEntryPage(log, 'b', 'p');
    expect(log.entries[1]?.pageId).toBe('p');
    expect(setEntryPage(log, 'b', 'p')).toBe(log);
    expect(setEntryPage(log, 'b', null).entries[1]?.pageId).toBeNull();
    expect(texts(removeEntry(log, 'a'))).toEqual(['zwei']);
    expect(removeEntry(log, 'x')).toBe(log);
  });

  it('stempelt neue Zeilen mit der laufenden Session und dem Ort der Gruppe', () => {
    let log = addNote(EMPTY_LOG, stamp(1), 'davor');
    log = startSession(log, { id: 's1', now: 2, realDate: '2031-03-05' });
    log = addNote(log, { ...stamp(3), placeId: 'a' }, 'erster');
    log = addTime(log, stamp(13), 10);
    log = endSession(log, 13);
    log = addNote(log, stamp(14), 'danach');
    expect(log.entries.map((e) => e.sessionId)).toEqual([null, 's1', 's1', null]);
    expect(log.entries.map((e) => e.placeId)).toEqual([null, 'a', null, null]);
    // Ändern lässt Session und Ort stehen.
    expect(editEntry(log, log.entries[1]!.id, 'anders').entries[1]).toMatchObject({ sessionId: 's1', placeId: 'a' });
    expect(removeEntry(log, log.entries[0]!.id).sessions).toBe(log.sessions);
  });

  it('eine Abmachung bekommt eine Frist – andere Zeilen nicht', () => {
    let log = addNote(EMPTY_LOG, { id: 'p', time: 1, at: 0 }, 'Zusage', null, { mark: 'promise' });
    log = addNote(log, { id: 'n', time: 2, at: 0 }, 'Notiz');
    expect(log.entries[0]?.due).toBeNull();
    const due = setEntryDue(log, 'p', 5000.4);
    expect(due.entries[0]?.due).toBe(5000);
    expect(setEntryDue(due, 'p', 5000)).toBe(due);
    expect(setEntryDue(due, 'n', 5000)).toBe(due);
    expect(setEntryDue(due, 'p', null).entries[0]?.due).toBeNull();
    // Wird aus der Abmachung eine andere Art, geht die Frist mit.
    expect(setEntryMark(due, 'p', 'rumor').entries[0]?.due).toBeNull();
  });
});

describe('Zurücknehmen', () => {
  it('die Zeile des Zeitsprungs verschwindet; eigene Zeilen bleiben', () => {
    let log = addTime(EMPTY_LOG, stamp(1010), 10);
    log = addNote(log, stamp(1010), 'Notiz');
    log = addTime(log, stamp(1070), 60);
    log = addClockFull(log, stamp(1070), { id: 'u', name: 'Alarm' }, true);
    log = addClockFull(log, stamp(1070), { id: 'v', name: 'Wache' }, false);
    const back = takeBackTime(log, 1070, 1010);
    expect(texts(back)).toEqual(['10 Min. vergangen', 'Notiz', 'Uhr „Wache“ ist voll']);
    // Eine nach dem Sprung geschriebene Zeile steht danach zur zurückgestellten Zeit.
    expect(back.entries[2]?.time).toBe(1010);
    expect(takeBackTime(back, 1010, 1010)).toBe(back);
    expect(takeBackTime(back, 1010, 1070)).toBe(back);
    expect(takeBackTime(EMPTY_LOG, 50, 10)).toBe(EMPTY_LOG);
  });

  it('eine umgeschriebene Zeile bleibt und gilt als zurückgenommen', () => {
    let log = addTime(EMPTY_LOG, { id: 't', time: 1060, at: 0 }, 60);
    log = editEntry(log, 't', 'Eine Stunde am Feuer');
    const back = takeBackTime(log, 1060, 1000);
    expect(back.entries).toHaveLength(1);
    expect(back.entries[0]).toMatchObject({ text: 'Eine Stunde am Feuer', undone: true });
    // Ein zweites Zurücknehmen fasst sie nicht noch einmal an.
    expect(takeBackTime(back, 1060, 1000)).toBe(back);
  });

  it('eine frühere Reise zurückgenommen: nur ihre Zeile geht, Späteres rückt um die Dauer zurück', () => {
    let log = addTime(EMPTY_LOG, stamp(1000), 30);
    log = addTravel(log, stamp(1120), 120, { pageId: 'a', title: 'Ort a' });
    log = addNote(log, stamp(1120), 'Ankunft');
    log = addTime(log, stamp(1130), 10);
    const back = takeBackTime(log, 1130, 1010);
    expect(texts(back)).toEqual(['30 Min. vergangen', 'Ankunft', '10 Min. vergangen']);
    expect(back.entries.map((e) => e.time)).toEqual([1000, 1000, 1010]);
  });

  it('ohne passende Zeile gehen alle Zeilen der zurückgenommenen Spanne', () => {
    let log = addTime(EMPTY_LOG, stamp(1010), 10);
    log = addTime(log, stamp(1020), 10);
    log = addTime(log, stamp(1500), 480);
    expect(texts(takeBackTime(log, 1500, 1005))).toEqual([]);
    expect(texts(takeBackTime(log, 1500, 1015))).toEqual(['10 Min. vergangen']);
  });
});

describe('logWorldChange', () => {
  it('Zeit vergeht', () => {
    const before = world();
    const log = logWorldChange(EMPTY_LOG, before, advanceTo(before, 1020), ctx());
    expect(log.entries).toHaveLength(1);
    expect(log.entries[0]).toMatchObject({ kind: 'time', text: '20 Min. vergangen', time: 1020, at: 7, minutes: 20 });
    expect(texts(logWorldChange(EMPTY_LOG, before, advanceTo(before, 1480), ctx('Lange Rast')))).toEqual(['Lange Rast, 8 Std. vergangen']);
  });

  it('Reise antreten: Zeit und Ort in einer Zeile', () => {
    const before = world({ placeId: 'a' });
    const after = startJourney(before, 120, 'b');
    const log = logWorldChange(EMPTY_LOG, before, after, ctx());
    expect(log.entries).toHaveLength(1);
    expect(log.entries[0]).toMatchObject({ kind: 'travel', text: 'Reise nach Ort b, 2 Std.', pageId: 'b', minutes: 120, time: 1120 });
    // Ohne Ziel: nur Zeit.
    expect(texts(logWorldChange(EMPTY_LOG, before, startJourney(before, 120, null), ctx()))).toEqual(['2 Std. vergangen']);
    // Ziel ohne Seite, die es noch gibt.
    expect(logWorldChange(EMPTY_LOG, before, startJourney(before, 60, 'fehlt'), ctx()).entries[0]).toMatchObject({ text: 'Reise, 1 Std.', pageId: null });
  });

  it('Ort wechselt', () => {
    const before = world({ placeId: 'a' });
    expect(logWorldChange(EMPTY_LOG, before, { ...before, placeId: 'b' }, ctx()).entries[0]).toMatchObject({ kind: 'place', text: 'Ort der Gruppe: Ort b', pageId: 'b', time: 1000 });
    expect(texts(logWorldChange(EMPTY_LOG, before, { ...before, placeId: null }, ctx()))).toEqual(['Aufenthaltsort offen']);
    // Zeit vergeht und der Ort wird zugleich entfernt: zwei Zeilen.
    expect(texts(logWorldChange(EMPTY_LOG, before, { ...before, now: 1010, placeId: null }, ctx()))).toEqual(['10 Min. vergangen', 'Aufenthaltsort offen']);
  });

  it('nichts von Belang: dieselbe Mitschrift', () => {
    const before = world({ placeId: 'a' });
    const log = addNote(EMPTY_LOG, stamp(1), 'x');
    expect(logWorldChange(log, before, { ...before, previousNow: 3 }, ctx())).toBe(log);
    expect(logWorldChange(log, before, before, ctx())).toBe(log);
  });

  it('Zeitsprung der Kopfleiste zurücknehmen', () => {
    const w0 = world();
    const w1 = advanceTo(w0, 1060);
    let log = logWorldChange(EMPTY_LOG, w0, w1, ctx());
    log = addNote(log, stamp(1060), 'bleibt');
    const w2 = undoAdvance(w1);
    log = logWorldChange(log, w1, w2, ctx());
    expect(texts(log)).toEqual(['bleibt']);
  });

  it('Reise zurücknehmen: die Zeile geht, der zurückgesetzte Ort schreibt keine neue', () => {
    const w0 = world({ placeId: 'a' });
    const w1 = startJourney(w0, 120, 'b');
    let log = logWorldChange(EMPTY_LOG, w0, w1, ctx());
    const w2 = advanceTo(w1, w1.now + 10);
    log = logWorldChange(log, w1, w2, ctx());
    expect(texts(log)).toEqual(['Reise nach Ort b, 2 Std.', '10 Min. vergangen']);
    const w3 = takeBackJourney(w2, journeyRecord(w0, w1));
    expect(w3).toMatchObject({ now: 1010, placeId: 'a' });
    log = logWorldChange(log, w2, w3, ctx());
    expect(texts(log)).toEqual(['10 Min. vergangen']);
    expect(log.entries[0]?.time).toBe(1010);
  });
});

describe('Reise zurücknehmen, nachdem mehr geschah', () => {
  /** Reise von a nach b (1 Std.), danach vergeht `later` Minuten mit Anlass; dann wird die Reise an der Karte zurückgenommen. */
  const run = (later: number, label?: string) => {
    const w0 = world({ placeId: 'a' });
    const w1 = startJourney(w0, 60, 'b');
    let log = logWorldChange(EMPTY_LOG, w0, w1, ctx());
    const w2 = advanceTo(w1, w1.now + later);
    log = logWorldChange(log, w1, w2, ctx(label));
    const w3 = takeBackJourney(w2, journeyRecord(w0, w1));
    expect(w3).toMatchObject({ now: 1000 + later, placeId: 'a' });
    return { log: logWorldChange(log, w2, w3, { ...ctx(), takeBack: true }), w3 };
  };

  it('danach eine lange Rast: die Reisezeile geht, die Rast bleibt und rückt zurück', () => {
    const { log } = run(480, 'Lange Rast');
    expect(texts(log)).toEqual(['Lange Rast, 8 Std. vergangen']);
    expect(log.entries[0]?.time).toBe(1480);
  });

  it('danach genau so viel Zeit wie die Reise: es geht die Reise, nicht der spätere Sprung', () => {
    const { log } = run(60);
    expect(texts(log)).toEqual(['1 Std. vergangen']);
    expect(log.entries[0]).toMatchObject({ kind: 'time', time: 1060 });
  });

  it('Notiz und Uhr-Zeile danach bleiben und rücken mit; die Zeile einer wieder leereren Uhr geht', () => {
    const w0 = world({ placeId: 'a' });
    const w1 = startJourney(w0, 60, 'b');
    let log = logWorldChange(EMPTY_LOG, w0, w1, ctx());
    log = addNote(log, stamp(1060), 'Am Tor');
    const w2 = advanceTo(w1, 1110);
    log = logWorldChange(log, w1, w2, ctx());
    log = addClockFull(log, stamp(1110), { id: 'u1', name: 'Alarm' }, true);
    log = addClockFull(log, stamp(1110), { id: 'u2', name: 'Flut' }, false);
    const w3 = takeBackJourney(w2, journeyRecord(w0, w1));
    // Die Uhr ist auch zur zurückgestellten Zeit noch voll: ihre Zeile rückt nur mit.
    const kept = logWorldChange(log, w2, w3, { ...ctx(), takeBack: true });
    expect(texts(kept)).toEqual(['Am Tor', '50 Min. vergangen', 'Uhr „Alarm“ ist voll', 'Uhr „Flut“ ist voll']);
    expect(kept.entries.map((e) => e.time)).toEqual([1000, 1050, 1050, 1050]);
    // Die Uhr ist wieder leerer: ihre von selbst geschriebene Zeile geht, die von Hand gefüllte nie.
    const gone = logWorldChange(log, w2, w3, { ...ctx(), takeBack: true, emptied: ['u1', 'u2'] });
    expect(texts(gone)).toEqual(['Am Tor', '50 Min. vergangen', 'Uhr „Flut“ ist voll']);
    // Eine umgeschriebene bleibt als zurückgenommen stehen.
    const edited = editEntry(log, log.entries[3]?.id ?? '', 'Alarm in der Burg');
    const marked = logWorldChange(edited, w2, w3, { ...ctx(), takeBack: true, emptied: ['u1'] });
    expect(marked.entries[2]).toMatchObject({ text: 'Alarm in der Burg', undone: true, time: 1050 });
  });

  it('Reise ohne Seite am Ziel: der Sprung wird auch außerhalb der Spanne gefunden', () => {
    const w0 = world({ placeId: 'a' });
    const w1 = startJourney(w0, 60, null);
    let log = logWorldChange(EMPTY_LOG, w0, w1, ctx('Reise'));
    const w2 = advanceTo(w1, w1.now + 480);
    log = logWorldChange(log, w1, w2, ctx('Lange Rast'));
    const w3 = takeBackJourney(w2, journeyRecord(w0, w1));
    expect(texts(logWorldChange(log, w2, w3, { ...ctx(), takeBack: true }))).toEqual(['Lange Rast, 8 Std. vergangen']);
  });

  it('Pfeil der Kopfleiste nach einer Reise: die Zeit geht zurück, der Ort bleibt – eine Ortszeile hält ihn fest', () => {
    const w0 = world({ placeId: 'a' });
    const w1 = startJourney(w0, 120, 'b');
    let log = logWorldChange(EMPTY_LOG, w0, w1, ctx());
    const w2 = undoAdvance(w1);
    expect(w2).toMatchObject({ now: 1000, placeId: 'b' });
    log = logWorldChange(log, w1, w2, ctx());
    expect(texts(log)).toEqual(['Ort der Gruppe: Ort b']);
    expect(log.entries[0]).toMatchObject({ kind: 'place', pageId: 'b', time: 1000, auto: false });
    // Nimmt die Karte danach auch den Ort zurück, geht diese Zeile wieder – ohne eine neue.
    const w3 = takeBackJourney(w2, journeyRecord(w0, w1));
    expect(w3).toMatchObject({ now: 1000, placeId: 'a' });
    expect(texts(logWorldChange(log, w2, w3, { ...ctx(), takeBack: true }))).toEqual([]);
  });

  it('Reise ohne vergangene Zeit zurücknehmen: die Ortszeile geht, keine zweite kommt dazu', () => {
    const w0 = world({ placeId: 'a' });
    const w1 = startJourney(w0, 0, 'b');
    let log = addNote(EMPTY_LOG, stamp(1000), 'vorher');
    log = logWorldChange(log, w0, w1, ctx());
    expect(texts(log)).toEqual(['vorher', 'Ort der Gruppe: Ort b']);
    const w2 = takeBackJourney(w1, journeyRecord(w0, w1));
    expect(w2.placeId).toBe('a');
    expect(texts(logWorldChange(log, w1, w2, { ...ctx(), takeBack: true }))).toEqual(['vorher']);
    // Ohne den Hinweis ist es ein gewöhnlicher Ortswechsel.
    expect(texts(logWorldChange(log, w1, w2, ctx()))).toEqual(['vorher', 'Ort der Gruppe: Ort b', 'Ort der Gruppe: Ort a']);
    // Umgeschrieben bleibt die Zeile als zurückgenommen; nennt die jüngste Ortszeile einen anderen Ort, bleibt alles.
    const edited = editEntry(log, log.entries[1]?.id ?? '', 'Ankunft am Fluss');
    expect(takeBackPlace(edited, 'b').entries[1]).toMatchObject({ text: 'Ankunft am Fluss', undone: true });
    expect(takeBackPlace(log, 'a')).toBe(log);
    expect(takeBackPlace(log, null)).toBe(log);
  });
});

describe('reviveLog', () => {
  it('liest eine gespeicherte Mitschrift unverändert', () => {
    let log = startSession(addNote(EMPTY_LOG, stamp(900, 98), 'davor'), { id: 's1', now: 1000, realDate: '2031-03-05', title: 'Das Boot' });
    log = addTravel(log, { ...stamp(1120), placeId: 'a' }, 120, { pageId: 'a', title: 'Ort a' });
    log = addClockFull(log, stamp(1120), { id: 'u', name: 'Alarm' }, true);
    log = editEntry(addNote(log, { id: 'n', time: 1120, at: 100 }, 'eins', 'p'), 'n', 'zwei');
    log = setEntryDue(addNote(log, { id: 'p', time: 1130, at: 101 }, 'Zusage', null, { mark: 'promise' }), 'p', 9000);
    log = { ...log, recapHidden: 's1' };
    expect(reviveLog(JSON.parse(JSON.stringify(log)))).toEqual(log);
    const ended = startSession(endSession(log, 1200), { id: 's2', now: 1300, realDate: '' });
    expect(reviveLog(JSON.parse(JSON.stringify(ended)))).toEqual(ended);
    expect(ended.runningId).toBe('s2');
  });

  it('macht aus den Trennzeilen „Neuer Abend“ der früheren Fassung Sessions – keine Zeile geht verloren', () => {
    const real = (day: number) => new Date(2031, 2, day, 19).getTime();
    const old = {
      entries: [
        { id: 'a', kind: 'note', text: 'vor dem ersten Abend', time: 100, at: real(1) },
        { id: 'e1', kind: 'evening', text: 'Abend vom 5. März 2031', time: 200, at: real(5) },
        { id: 'b', kind: 'note', text: 'am ersten Abend', time: 210, at: real(5) },
        { id: 'c', kind: 'time', text: '1 Std. vergangen', time: 270, at: real(5), minutes: 60, auto: true },
        { id: 'e2', kind: 'evening', text: 'Die Nacht am Fluss', time: 1700, at: real(12), edited: true },
        { id: 'd', kind: 'note', text: 'am zweiten Abend', time: 1650, at: real(12), mark: 'promise', status: 'open' },
        { id: 'e3', kind: 'evening', text: 'Abend vom 19. März 2031', time: 3000, at: 0 },
      ],
    };
    const log = reviveLog(old);
    expect(log.entries.map((e) => [e.id, e.sessionId])).toEqual([['a', null], ['b', 'e1'], ['c', 'e1'], ['d', 'e2']]);
    expect(log.sessions).toEqual([
      { id: 'e1', number: 1, title: '', realDate: '2031-03-05', startAt: 200, endAt: 270 },
      { id: 'e2', number: 2, title: 'Die Nacht am Fluss', realDate: '2031-03-12', startAt: 1650, endAt: 1700 },
      { id: 'e3', number: 3, title: '', realDate: '', startAt: 3000, endAt: 3000 },
    ]);
    // Keine läuft: der Spielleiter beginnt eine neue oder setzt die letzte fort.
    expect(log.runningId).toBeNull();
    expect(log.recapHidden).toBeNull();
    // Einmal umgewandelt, bleibt es dabei.
    expect(reviveLog(JSON.parse(JSON.stringify(log)))).toEqual(log);
    // Nur Trennzeilen: auch dann bleiben die Abende als Sessions erhalten.
    expect(reviveLog({ entries: [old.entries[1]] }).sessions).toHaveLength(1);
  });

  it('liest Sessions vorsichtig: Unbekanntes und Unpassendes fällt weg', () => {
    const log = reviveLog({
      entries: [{ id: 'a', text: 'Zeile', sessionId: 'fehlt' }, { id: 'b', text: 'Zeile', sessionId: 's1', due: 5 }, { id: 'c', text: 'ohne', sessionId: null }],
      sessions: [{ id: 's1', number: 2.4, title: 7, realDate: 'gestern', startAt: 50, endAt: 10 }, { id: 's1', number: 9 }, { number: 3 }, null],
      runningId: 'fehlt',
      recapHidden: 's1',
    });
    expect(log.sessions).toEqual([{ id: 's1', number: 2, title: '', realDate: '', startAt: 50, endAt: 50 }]);
    expect(log.entries.map((e) => e.sessionId)).toEqual([null, 's1', null]);
    expect(log.entries[1]?.due).toBeNull();
    expect(log.runningId).toBeNull();
    expect(log.recapHidden).toBe('s1');
    expect(realDateOf(new Date(2031, 2, 5, 12).getTime())).toBe('2031-03-05');
    expect(realDateOf(0)).toBe('');
  });

  it('gibt bei Unlesbarem eine leere Mitschrift', () => {
    for (const raw of [null, undefined, 4, 'x', {}, { entries: 'nein' }, []]) expect(reviveLog(raw)).toEqual(EMPTY_LOG);
  });

  it('repariert Beschädigtes und alte Fassungen', () => {
    const log = reviveLog({
      entries: [
        { id: 'a', text: 'ohne alles' },
        { id: 'a', text: 'doppelt' },
        { text: 'ohne id' },
        { id: 'b' },
        null,
        { id: 'c', kind: 'time', text: '1 Std. vergangen', time: 60.4, at: 'x', minutes: -5, pageId: '', undone: true },
        { id: 'd', kind: 'seltsam', text: 'unbekannte Art', time: -9, clockId: 'u', auto: true, edited: true },
      ],
    });
    expect(log.entries).toEqual([
      { id: 'a', kind: 'note', text: 'ohne alles', time: 0, at: 0, pageId: null, minutes: null, clockId: null, eventId: null, auto: false, edited: false, undone: false, mark: null, status: null, refs: [], pages: [], sessionId: null, placeId: null, due: null },
      { id: 'c', kind: 'time', text: '1 Std. vergangen', time: 60, at: 0, pageId: null, minutes: 0, clockId: null, eventId: null, auto: true, edited: false, undone: true, mark: null, status: null, refs: [], pages: [], sessionId: null, placeId: null, due: null },
      { id: 'd', kind: 'note', text: 'unbekannte Art', time: 0, at: 0, pageId: null, minutes: null, clockId: 'u', eventId: null, auto: true, edited: true, undone: false, mark: null, status: null, refs: [], pages: [], sessionId: null, placeId: null, due: null },
    ]);
    // Auch eine bloße Liste wird gelesen.
    expect(reviveLog([{ id: 'x', text: 'Zeile' }]).entries).toHaveLength(1);
  });
});

describe('Gelöschtes zurückholen', () => {
  it('setzt die Zeile an ihre alte Stelle', () => {
    let log = addNote(EMPTY_LOG, { id: 'a', time: 1, at: 0 }, 'eins');
    log = addNote(log, { id: 'b', time: 2, at: 0 }, 'zwei');
    log = addNote(log, { id: 'c', time: 3, at: 0 }, 'drei');
    const gone = log.entries[1]!;
    const less = removeEntry(log, 'b');
    expect(restoreEntry(less, gone, 1)).toEqual(log);
    // Schon wieder da: nichts zu tun. Stelle außerhalb: ans Ende.
    expect(restoreEntry(log, gone, 1)).toBe(log);
    expect(texts(restoreEntry(less, gone, 99))).toEqual(['eins', 'drei', 'zwei']);
    expect(texts(restoreEntry(less, gone, -3))).toEqual(['zwei', 'eins', 'drei']);
  });

  it('kommt ohne Session zurück, wenn es ihre Session nicht mehr gibt', () => {
    let log = startSession(EMPTY_LOG, { id: 's', now: 1, realDate: '' });
    log = addNote(log, { id: 'a', time: 1, at: 0 }, 'eins');
    log = addNote(log, { id: 'b', time: 2, at: 0 }, 'zwei');
    const gone = log.entries[1]!;
    expect(gone.sessionId).toBe('s');
    const less = removeEntry(log, 'b');
    // Die Session gibt es noch: die Zeile behält sie.
    expect(restoreEntry(less, gone, 1).entries[1]?.sessionId).toBe('s');
    const back = restoreEntry(deleteSession(less, 's'), gone, 1);
    expect(back.entries.map((e) => [e.text, e.sessionId])).toEqual([['eins', null], ['zwei', null]]);
  });
});

describe('Ereignisse des Kalenders', () => {
  const started = (eventId: string, time: number, pageId: string | null = null) => ({ eventId, title: `Ereignis ${eventId}`, time, pageId });

  it('schreibt den Beginn mit seiner Zeit vor die Zeile des Zeitsprungs', () => {
    const before = world();
    const log = logWorldChange(EMPTY_LOG, before, advanceTo(before, 1060), { ...ctx(), started: [started('e', 1030, 'p')] });
    expect(texts(log)).toEqual(['Ereignis beginnt: Ereignis e', '1 Std. vergangen']);
    expect(log.entries[0]).toMatchObject({ kind: 'event', eventId: 'e', time: 1030, pageId: 'p', auto: true });
    // Ohne vergangene Zeit entsteht keine Zeile.
    expect(logWorldChange(EMPTY_LOG, before, { ...before, placeId: 'a' }, { ...ctx(), started: [started('e', 1000)] }).entries.map((e) => e.kind)).toEqual(['place']);
    expect(addEventStart(EMPTY_LOG, stamp(5), { id: 'x', title: ' ', pageId: null }).entries[0]?.text).toBe('Ereignis beginnt: Ohne Titel');
  });

  it('nimmt die Zeile mit dem Zeitsprung zurück', () => {
    const before = world();
    const after = advanceTo(before, 1060);
    const log = logWorldChange(EMPTY_LOG, before, after, { ...ctx(), started: [started('e', 1030)] });
    expect(logWorldChange(log, after, undoAdvance(after), ctx()).entries).toEqual([]);
  });

  it('lässt stehen, was vor der neuen Zeit begann, und eigene Zeilen', () => {
    const w0 = world();
    const w1 = advanceTo(w0, 1060);
    const w2 = advanceTo(w1, 1120);
    let log = logWorldChange(EMPTY_LOG, w0, w1, { ...ctx(), started: [started('a', 1030)] });
    log = addNote(log, stamp(1060), 'Eigene Zeile');
    log = logWorldChange(log, w1, w2, { ...ctx(), started: [started('b', 1100)] });
    expect(texts(log)).toEqual(['Ereignis beginnt: Ereignis a', '1 Std. vergangen', 'Eigene Zeile', 'Ereignis beginnt: Ereignis b', '1 Std. vergangen']);
    expect(texts(logWorldChange(log, w2, undoAdvance(w2), ctx()))).toEqual(['Ereignis beginnt: Ereignis a', '1 Std. vergangen', 'Eigene Zeile']);
  });

  it('eine umgeschriebene Zeile bleibt als zurückgenommen stehen', () => {
    let log = addEventStart(EMPTY_LOG, { id: 'x', time: 1030, at: 0 }, { id: 'e', title: 'Markt', pageId: null });
    log = addEventStart(log, { id: 'y', time: 900, at: 0 }, { id: 'f', title: 'Früher', pageId: null });
    expect(takeBackEvents(log, 1060, 1030)).toBe(log);
    expect(takeBackEvents(log, 1060, 1000).entries.map((e) => e.id)).toEqual(['y']);
    const edited = editEntry(log, 'x', 'Der Markt öffnet');
    const back = takeBackEvents(edited, 1060, 1000);
    expect(back.entries.find((e) => e.id === 'x')).toMatchObject({ text: 'Der Markt öffnet', undone: true });
    expect(takeBackEvents(back, 1060, 0).entries.map((e) => e.id)).toEqual(['x']);
  });

  it('lässt Zeilen stehen, die außerhalb der zurückgenommenen Spanne liegen – etwa die früherer Abende', () => {
    // Die Weltzeit wurde im Kalender weit zurückgestellt; die Zeile eines früheren Abends trägt eine viel spätere Zeit.
    const old = addEventStart(EMPTY_LOG, { id: 'alt', time: 500000, at: 0 }, { id: 'e', title: 'Fest', pageId: null });
    expect(takeBackEvents(old, 1060, 1000)).toBe(old);
    expect(takeBackEvents(old, 1000, 1060)).toBe(old);
    const w0 = world();
    const w1 = advanceTo(w0, 1060);
    const log = logWorldChange(old, w0, w1, ctx());
    expect(texts(log)).toEqual(['Ereignis beginnt: Fest', '1 Std. vergangen']);
    expect(texts(logWorldChange(log, w1, undoAdvance(w1), ctx()))).toEqual(['Ereignis beginnt: Fest']);
  });

  it('schreibt jeden Beginn nur einmal, auch wenn die Zeit ein zweites Mal darüber läuft', () => {
    const w0 = world();
    const w1 = advanceTo(w0, 1060);
    const first = logWorldChange(EMPTY_LOG, w0, w1, { ...ctx(), started: [started('e', 1030)] });
    // Außerhalb des Leitens wurde die Zeit zurückgestellt – die Mitschrift blieb, wie sie war.
    const second = logWorldChange(first, w0, w1, { ...ctx(), started: [started('e', 1030), started('f', 1040)] });
    expect(second.entries.filter((e) => e.kind === 'event').map((e) => [e.eventId, e.time])).toEqual([['e', 1030], ['f', 1040]]);
    // Eine Wiederholung beginnt zu einer anderen Zeit: eigene Zeile.
    const w2 = advanceTo(w1, 1120);
    const third = logWorldChange(second, w1, w2, { ...ctx(), started: [started('e', 1100)] });
    expect(third.entries.filter((e) => e.eventId === 'e').map((e) => e.time)).toEqual([1030, 1100]);
    // Eine zurückgenommene (umgeschriebene) Zeile zählt nicht als vorhanden.
    const undone = { ...first, entries: first.entries.map((e) => (e.kind === 'event' ? { ...e, edited: true, undone: true } : e)) };
    expect(logWorldChange(undone, w0, w1, { ...ctx(), started: [started('e', 1030)] }).entries.filter((e) => e.kind === 'event')).toHaveLength(2);
  });

  it('nimmt mit einer Reise auch die Ereigniszeilen ihres Ziels zurück, wenn danach noch Zeit verging', () => {
    // 10:00 am Ort o. Reise nach p, 2 Std.; um 11:00 beginnt dort der Markt. Danach vergeht 1 Std.
    const w0 = world({ now: 600, placeId: 'o' });
    const w1 = advanceTo({ ...w0, placeId: 'p' }, 720);
    const w2 = advanceTo(w1, 780);
    let log = logWorldChange(EMPTY_LOG, w0, w1, { ...ctx(), started: [started('ueberall', 630), started('markt', 660)] });
    log = logWorldChange(log, w1, w2, ctx());
    expect(texts(log)).toEqual(['Ereignis beginnt: Ereignis ueberall', 'Ereignis beginnt: Ereignis markt', 'Reise nach Ort p, 2 Std.', '1 Std. vergangen']);
    // Die Reise wird an der Karte zurückgenommen: 11:00, wieder am Ort o. Der Markt zählt dort nicht.
    const w3: World = { ...w2, now: 660, placeId: 'o' };
    const back = logWorldChange(log, w2, w3, { ...ctx(), takeBack: true, eventCounts: (id) => id === 'ueberall' });
    expect(back.entries.map((e) => [e.text, e.time])).toEqual([['Ereignis beginnt: Ereignis ueberall', 630], ['1 Std. vergangen', 660]]);
    // Ohne Auskunft über den Ort gehen alle Ereigniszeilen der Reise mit.
    expect(texts(logWorldChange(log, w2, w3, { ...ctx(), takeBack: true }))).toEqual(['1 Std. vergangen']);
    // Eine umgeschriebene bleibt als zurückgenommen stehen.
    const marktId = log.entries[1]!.id;
    const edited = logWorldChange(editEntry(log, marktId, 'Der Markt öffnet'), w2, w3, { ...ctx(), takeBack: true, eventCounts: (id) => id === 'ueberall' });
    expect(edited.entries.find((e) => e.id === marktId)).toMatchObject({ text: 'Der Markt öffnet', undone: true });
  });

  it('lässt Ereigniszeilen stehen, die nicht zur zurückgenommenen Reise gehören', () => {
    const w0 = world({ now: 600, placeId: 'o' });
    const w1 = advanceTo(w0, 660);
    const w2 = advanceTo({ ...w1, placeId: 'p' }, 780);
    const w3 = advanceTo(w2, 840);
    let log = logWorldChange(EMPTY_LOG, w0, w1, { ...ctx(), started: [started('frueh', 630)] });
    log = logWorldChange(log, w1, w2, { ...ctx(), started: [started('markt', 700)] });
    log = logWorldChange(log, w2, w3, ctx());
    const back = logWorldChange(log, w3, { ...w3, now: 720, placeId: 'o' }, { ...ctx(), takeBack: true, eventCounts: () => false });
    expect(texts(back)).toEqual(['Ereignis beginnt: Ereignis frueh', '1 Std. vergangen', '1 Std. vergangen']);
    // Der gewöhnliche Pfeil (letzter Zeitsprung, kein Ortswechsel) rührt die Zeilen der Reise nicht an.
    expect(texts(logWorldChange(log, w3, undoAdvance(w3), ctx()))).toEqual(['Ereignis beginnt: Ereignis frueh', '1 Std. vergangen', 'Ereignis beginnt: Ereignis markt', 'Reise nach Ort p, 2 Std.']);
  });

  it('liest gespeicherte Zeilen wieder', () => {
    const log = reviveLog({ entries: [{ id: 'a', kind: 'event', text: 'Ereignis beginnt: Markt', time: 1030, eventId: 'e' }] });
    expect(log.entries[0]).toMatchObject({ kind: 'event', eventId: 'e', auto: true });
  });
});

describe('Arten, Stand und genannte Seiten', () => {
  const refB = { pageId: 'b', label: 'Person b' };

  it('eine eigene Zeile trägt Art, Stand und die mit „@“ genannten Seiten', () => {
    const log = addNote(EMPTY_LOG, stamp(10), ' Person b verspricht ein Boot ', null, { mark: 'promise', refs: [refB, { pageId: 'x', label: 'steht nicht im Text' }] });
    expect(log.entries[0]).toMatchObject({ kind: 'note', mark: 'promise', status: 'open', refs: [refB], text: 'Person b verspricht ein Boot' });
    expect(addNote(EMPTY_LOG, stamp(10), 'Kampf am Tor', null, { mark: 'fight' }).entries[0]).toMatchObject({ mark: 'fight', status: null, refs: [], pages: [] });
    expect(addNote(EMPTY_LOG, stamp(10), 'Nur eine Notiz').entries[0]).toMatchObject({ mark: null, status: null, refs: [], pages: [] });
  });

  it('behält von den genannten Seiten nur, deren Name im Text steht – jede einmal', () => {
    expect(keepRefs('Person b und Ort a', [refB, refB, { pageId: 'a', label: ' Ort a ' }, { pageId: 'c', label: 'Ort c' }, { pageId: 'd', label: '' }])).toEqual([
      refB,
      { pageId: 'a', label: 'Ort a' },
    ]);
  });

  it('beim Berichtigen des Textes fallen Verweise weg, deren Name nicht mehr dasteht', () => {
    const log = addNote(EMPTY_LOG, { id: 'n', time: 1, at: 0 }, 'Person b am Tor', null, { refs: [refB] });
    expect(editEntry(log, 'n', 'Person b am Hafen').entries[0]?.refs).toEqual([refB]);
    expect(editEntry(log, 'n', 'Jemand am Tor').entries[0]?.refs).toEqual([]);
  });

  it('die Art lässt sich nachträglich setzen und nehmen – nur an eigenen Zeilen', () => {
    let log = addNote(EMPTY_LOG, { id: 'n', time: 1, at: 0 }, 'Ein Boot gegen Hilfe');
    log = addTime(log, { id: 't', time: 61, at: 0 }, 60);
    const promise = setEntryMark(log, 'n', 'promise');
    expect(promise.entries[0]).toMatchObject({ mark: 'promise', status: 'open', edited: false });
    expect(setEntryMark(promise, 'n', 'promise')).toBe(promise);
    const kept = setEntryStatus(promise, 'n', 'yes');
    expect(kept.entries[0]?.status).toBe('yes');
    expect(setEntryMark(kept, 'n', 'rumor').entries[0]).toMatchObject({ mark: 'rumor', status: 'yes' });
    expect(setEntryMark(kept, 'n', null).entries[0]).toMatchObject({ mark: null, status: null });
    expect(setEntryMark(log, 't', 'fight')).toBe(log);
    expect(setEntryStatus(log, 'n', 'yes')).toBe(log);
    expect(setEntryStatus(kept, 'n', 'yes')).toBe(kept);
  });

  it('eine Seite an der Zeile nennen: steht ihr Name im Text, wird er zum Verweis', () => {
    const log = addNote(EMPTY_LOG, { id: 'n', time: 1, at: 0 }, 'Der Alte vom Hafen winkt');
    const named = linkEntryPage(log, 'n', { pageId: 'b', names: ['Person b', 'Der Alte'] });
    expect(named.entries[0]).toMatchObject({ pageId: null, refs: [{ pageId: 'b', label: 'Der Alte' }] });
    expect(linkEntryPage(named, 'n', { pageId: 'b', names: ['Person b'] })).toBe(named);
    const marked = linkEntryPage(named, 'n', { pageId: 'a', names: ['Ort a'] });
    expect(marked.entries[0]).toMatchObject({ pageId: 'a' });
    expect(entryPageIds(marked.entries[0]!)).toEqual(['a', 'b']);
    const loose = unlinkEntryPage(marked, 'n', 'b');
    expect(loose.entries[0]).toMatchObject({ pageId: 'a', refs: [], text: 'Der Alte vom Hafen winkt' });
    expect(unlinkEntryPage(loose, 'n', 'a').entries[0]?.pageId).toBeNull();
    expect(unlinkEntryPage(loose, 'n', 'fehlt')).toBe(loose);
  });

  it('eine weitere Seite nennen ersetzt nie die Seite, die die Zeile schon trägt', () => {
    // Eigene Zeile mit Seite a als Marke; Seite b steht nicht im Text.
    const note = addNote(EMPTY_LOG, { id: 'n', time: 1, at: 0 }, 'Ein Fremder winkt', 'a');
    const both = linkEntryPage(note, 'n', { pageId: 'b', names: ['Person b'] });
    expect(both.entries[0]).toMatchObject({ pageId: 'a', pages: ['b'] });
    expect(entryPageIds(both.entries[0]!)).toEqual(['a', 'b']);
    expect(linesOfPage(both, 'a')).toHaveLength(1);
    expect(linesOfPage(both, 'b')).toHaveLength(1);
    expect(linkEntryPage(both, 'n', { pageId: 'b', names: ['Person b'] })).toBe(both);
    const three = linkEntryPage(both, 'n', { pageId: 'c', names: [] });
    expect(entryPageIds(three.entries[0]!)).toEqual(['a', 'b', 'c']);
    // Lösen nimmt genau die eine Seite.
    expect(unlinkEntryPage(three, 'n', 'b').entries[0]).toMatchObject({ pageId: 'a', pages: ['c'] });
    expect(unlinkEntryPage(three, 'n', 'a').entries[0]).toMatchObject({ pageId: null, pages: ['b', 'c'] });
  });

  it('eine Reisezeile behält ihr Ziel, wenn eine weitere Seite genannt wird – und wird beim Zurücknehmen noch gefunden', () => {
    const w0 = world({ placeId: 'a' });
    const w1 = advanceTo({ ...w0, placeId: 'p' }, 1120);
    const log = logWorldChange(EMPTY_LOG, w0, w1, ctx());
    const id = log.entries[0]!.id;
    const linked = linkEntryPage(log, id, { pageId: 'b', names: ['Person b'] });
    expect(linked.entries[0]).toMatchObject({ kind: 'travel', pageId: 'p', pages: ['b'] });
    expect(linesOfPage(linked, 'p')).toHaveLength(1);
    expect(linesOfPage(linked, 'b')).toHaveLength(1);
    // Auch ohne eigenes Ziel wird `pageId` einer von selbst entstandenen Zeile nicht belegt.
    const time = addTime(EMPTY_LOG, { id: 't', time: 5, at: 0 }, 10);
    expect(linkEntryPage(time, 't', { pageId: 'b', names: [] }).entries[0]).toMatchObject({ pageId: null, pages: ['b'] });
    expect(takeBackTime(linked, 1120, 1000, { journey: true, placeId: 'p' }).entries).toEqual([]);
  });

  it('liest weitere Seiten einer Zeile wieder; ältere Stände ohne sie bleiben lesbar', () => {
    const log = reviveLog({ entries: [
      { id: 'a', kind: 'note', text: 'Zeile', time: 1, pageId: 'p', pages: ['q', 'p', 'q', 7, ''] },
      { id: 'b', kind: 'note', text: 'Alt', time: 2 },
    ] });
    expect(log.entries[0]?.pages).toEqual(['q']);
    expect(log.entries[1]?.pages).toEqual([]);
  });

  it('ein Name zählt nur als eigenes Wort, nicht mitten in einem längeren', () => {
    const ost = { pageId: 'p', label: 'Ost' };
    expect(findLabel('Im Osten liegt Ost', 'Ost')).toBe(15);
    expect(findLabel('Im Osten', 'Ost')).toBe(-1);
    expect(findLabel('Nordost', 'Ost')).toBe(-1);
    expect(findLabel('Ost, Ost.', 'Ost', 1)).toBe(5);
    expect(findLabel('(Ost)', 'Ost')).toBe(1);
    expect(findLabel('Tor 12 und Tor 1', 'Tor 1')).toBe(11);
    expect(findLabel('Über Östen', 'Öst')).toBe(-1);
    expect(findLabel('egal', '')).toBe(-1);
    expect(textParts('Im Osten liegt Ost', [ost])).toEqual([
      { text: 'Im Osten liegt ', pageId: null },
      { text: 'Ost', pageId: 'p' },
    ]);
    expect(keepRefs('Im Osten', [ost])).toEqual([]);
    expect(keepRefs('Im Osten liegt Ost.', [ost])).toEqual([ost]);
    // Berichtigen, bei dem der Name verschwindet, löst den Verweis – auch wenn die Buchstaben in einem anderen Wort stehen.
    const log = addNote(EMPTY_LOG, { id: 'n', time: 1, at: 0 }, 'Rast in Ost', null, { refs: [ost] });
    expect(editEntry(log, 'n', 'Rast im Osten').entries[0]?.refs).toEqual([]);
    // Eine Seite nennen macht kein Wortstück zum Verweis: sie wird Marke.
    const plain = addNote(EMPTY_LOG, { id: 'm', time: 1, at: 0 }, 'Weiter nach Osten');
    expect(linkEntryPage(plain, 'm', { pageId: 'p', names: ['Ost'] }).entries[0]).toMatchObject({ pageId: 'p', refs: [] });
  });

  it('findet die Zeilen einer Seite, neueste zuerst', () => {
    let log = addNote(EMPTY_LOG, stamp(1), 'Person b am Tor', null, { refs: [refB] });
    log = addNote(log, stamp(2), 'Etwas anderes');
    log = addTravel(log, stamp(3), 60, { pageId: 'b', title: 'Person b' });
    expect(linesOfPage(log, 'b').map((e) => e.time)).toEqual([3, 1]);
    expect(linesOfPage(log, 'fehlt')).toEqual([]);
  });

  it('teilt den Text an den Namen genannter Seiten, der längste Name gewinnt', () => {
    expect(textParts('Person b trifft Person bb.', [refB, { pageId: 'bb', label: 'Person bb' }])).toEqual([
      { text: 'Person b', pageId: 'b' },
      { text: ' trifft ', pageId: null },
      { text: 'Person bb', pageId: 'bb' },
      { text: '.', pageId: null },
    ]);
    expect(textParts('Nichts genannt', [])).toEqual([{ text: 'Nichts genannt', pageId: null }]);
    expect(textParts('', [refB])).toEqual([]);
  });

  it('liest alte Mitschriften ohne die neuen Felder und wirft Unpassendes weg', () => {
    const log = reviveLog({
      entries: [
        { id: 'alt', kind: 'note', text: 'Alte Zeile', time: 5 },
        { id: 'neu', kind: 'note', text: 'Person b verspricht', time: 6, mark: 'promise', status: 'yes', refs: [refB, { pageId: 'x', label: 'fehlt im Text' }, 'kaputt', { pageId: 7 }] },
        { id: 'offen', kind: 'note', text: 'Ein Gerücht', time: 7, mark: 'rumor' },
        { id: 'falsch', kind: 'note', text: 'Unbekannte Art', time: 8, mark: 'gibt-es-nicht', status: 'yes' },
        { id: 'zeit', kind: 'time', text: '1 Std. vergangen', time: 9, minutes: 60, mark: 'fight' },
      ],
    });
    expect(log.entries.map((e) => [e.id, e.mark, e.status, e.refs])).toEqual([
      ['alt', null, null, []],
      ['neu', 'promise', 'yes', [refB]],
      ['offen', 'rumor', 'open', []],
      ['falsch', null, null, []],
      ['zeit', null, null, []],
    ]);
  });
});

import { describe, expect, it } from 'vitest';
import { advanceTo, EMPTY_WORLD, undoAdvance, type World } from './calendar';
import {
  addClockFull, addNote, addPlace, addTime, addTravel, clockText, currentEvening, editEntry, EMPTY_LOG, evenings, eveningText, logWorldChange, newEvening,
  placeText, removeEntry, restoreEntry, reviveLog, setEntryPage, takeBackPlace, takeBackTime, timeText, travelText, type SessionLog,
} from './sessionLog';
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
    expect(eveningText(new Date(2031, 2, 5, 12).getTime())).toBe('Abend vom 5. März 2031');
  });
});

describe('Zeilen', () => {
  it('eigene Zeile mit Weltzeit, echter Zeit und Seite', () => {
    const log = addNote(EMPTY_LOG, { id: 'a', time: 1000, at: 5 }, '  Die Wache schläft  ', 'p1');
    expect(log.entries).toEqual([
      { id: 'a', kind: 'note', text: 'Die Wache schläft', time: 1000, at: 5, pageId: 'p1', minutes: null, clockId: null, auto: false, edited: false, undone: false },
    ]);
    expect(addNote(log, stamp(1), '   ')).toBe(log);
    expect(EMPTY_LOG.entries).toEqual([]);
  });

  it('Zeit, Reise, Ort, Uhr und neuer Abend', () => {
    let log = newEvening(EMPTY_LOG, stamp(1000, new Date(2031, 2, 5, 19).getTime()));
    log = addTime(log, stamp(1020), 20);
    log = addTravel(log, stamp(1140), 120, { pageId: 'a', title: 'Ort a' });
    log = addTravel(log, stamp(1200), 60, null);
    log = addPlace(log, stamp(1200), { pageId: 'b', title: 'Ort b' });
    log = addPlace(log, stamp(1200), null);
    log = addClockFull(log, stamp(1200), { id: 'u', name: 'Alarm' }, true);
    expect(texts(log)).toEqual([
      'Abend vom 5. März 2031', '20 Min. vergangen', 'Reise nach Ort a, 2 Std.', 'Reise, 1 Std.', 'Ort der Gruppe: Ort b', 'Aufenthaltsort offen', 'Uhr „Alarm“ ist voll',
    ]);
    expect(log.entries.map((e) => e.kind)).toEqual(['evening', 'time', 'travel', 'travel', 'place', 'place', 'clock']);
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

  it('kennt den laufenden Abend und alle Abende', () => {
    let log = addNote(EMPTY_LOG, stamp(1), 'davor');
    expect(currentEvening(log).map((e) => e.text)).toEqual(['davor']);
    log = newEvening(log, { id: 'e1', time: 2, at: new Date(2031, 2, 5, 19).getTime() });
    log = addNote(log, stamp(3), 'erster');
    log = newEvening(log, { id: 'e2', time: 4, at: new Date(2031, 2, 12, 19).getTime() });
    log = addNote(addNote(log, stamp(5), 'zweiter'), stamp(6), 'dritter');
    expect(currentEvening(log).map((e) => e.text)).toEqual(['Abend vom 12. März 2031', 'zweiter', 'dritter']);
    const list = evenings(log);
    expect(list.map((e) => e.head?.id ?? null)).toEqual([null, 'e1', 'e2']);
    expect(list.map((e) => e.entries.map((x) => x.text))).toEqual([['davor'], ['erster'], ['zweiter', 'dritter']]);
    expect(evenings(EMPTY_LOG)).toEqual([]);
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
    let log = newEvening(EMPTY_LOG, stamp(1000, 99));
    log = addTravel(log, stamp(1120), 120, { pageId: 'a', title: 'Ort a' });
    log = addClockFull(log, stamp(1120), { id: 'u', name: 'Alarm' }, true);
    log = editEntry(addNote(log, { id: 'n', time: 1120, at: 100 }, 'eins', 'p'), 'n', 'zwei');
    expect(reviveLog(JSON.parse(JSON.stringify(log)))).toEqual(log);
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
      { id: 'a', kind: 'note', text: 'ohne alles', time: 0, at: 0, pageId: null, minutes: null, clockId: null, auto: false, edited: false, undone: false },
      { id: 'c', kind: 'time', text: '1 Std. vergangen', time: 60, at: 0, pageId: null, minutes: 0, clockId: null, auto: true, edited: false, undone: true },
      { id: 'd', kind: 'note', text: 'unbekannte Art', time: 0, at: 0, pageId: null, minutes: null, clockId: 'u', auto: true, edited: true, undone: false },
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
});

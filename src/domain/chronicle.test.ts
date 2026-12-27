import { msLimit } from './testLimit';
import { describe, expect, it } from 'vitest';
import {
  filterKey, filterLabel, hasOwnLine, infoName, infoOfEntry, lineHaystack, lineWeight, memoryFacts, NO_SESSION, openPromises, pageMemory,
  recap, recapLines, searchWords, sessionInfos, shownFilterKeys, tableRecap,
} from './chronicle';
import { addNote, addTime, addTravel, EMPTY_LOG, setEntryStatus, type LogEntry, type SessionLog } from './sessionLog';
import { endSession, hideRecap, retitleSession, startSession } from './sessions';

// Erfundene Welt: Seiten heißen „Ort a“, „Person b“.
let n = 0;
const stamp = (time: number, at = 0) => ({ id: `c${++n}`, time, at });
const last = (log: SessionLog): LogEntry => log.entries[log.entries.length - 1] as LogEntry;

/** Eine Zeile ohne Session, Session 1 mit fünf Zeilen (beendet), Session 2 läuft und ist noch leer. */
function sample(): SessionLog {
  let log = addNote(EMPTY_LOG, stamp(100), 'Zeile vor allem');
  log = startSession(log, { id: 's1', now: 200, realDate: '2031-03-05' });
  log = addNote(log, stamp(210), 'Die Gruppe trifft Person b', null, { mark: 'meeting', refs: [{ pageId: 'b', label: 'Person b' }] });
  log = addTime(log, stamp(270), 60);
  log = addNote(log, stamp(280), 'Person b verspricht ein Boot', null, { mark: 'promise', refs: [{ pageId: 'b', label: 'Person b' }] });
  log = addNote(log, stamp(300), 'Es regnet');
  log = addTravel(log, stamp(1700), 1400, { pageId: 'a', title: 'Ort a' });
  log = startSession(log, { id: 's2', now: 1700, realDate: '2031-03-12' });
  return log;
}

describe('Sessions der Chronik', () => {
  it('ordnet die Zeilen ihren Sessions zu und zählt mit', () => {
    const infos = sessionInfos(sample());
    expect(infos.map((v) => [v.id, v.lines.length, v.own, v.running])).toEqual([[NO_SESSION, 1, 1, false], ['s1', 5, 3, false], ['s2', 0, 0, true]]);
    expect(infos[1]).toMatchObject({ start: 210, end: 1700 });
    expect(infos[2]).toMatchObject({ start: null, end: null });
    expect(sessionInfos(EMPTY_LOG)).toEqual([]);
    // Ohne lose Zeilen gibt es keinen Abschnitt „Ohne Session“.
    expect(sessionInfos(startSession(EMPTY_LOG, { id: 's', now: 1, realDate: '' })).map((v) => v.id)).toEqual(['s']);
  });

  it('nennt Sessions beim Namen und findet den Abschnitt einer Zeile', () => {
    const log = retitleSession(sample(), 's1', 'Das Boot');
    const infos = sessionInfos(log);
    expect(infos.map(infoName)).toEqual(['Ohne Session', 'Session 1 – Das Boot', 'Session 2']);
    expect(infoOfEntry(infos, log.entries[0]!.id)?.id).toBe(NO_SESSION);
    expect(infoOfEntry(infos, log.entries[3]!.id)?.id).toBe('s1');
    expect(infoOfEntry(infos, 'fehlt')).toBeNull();
  });
});

describe('Rückblick „Letztes Mal“', () => {
  it('wählt die gewichtigsten Zeilen der vorigen Session, in ihrer Reihenfolge', () => {
    const back = tableRecap(sample(), 3)!;
    expect(back.session.id).toBe('s1');
    // Abmachung (5), Reise (4), dann von den Dreien die spätere: „Es regnet“.
    expect(back.lines.map((e) => e.text)).toEqual(['Person b verspricht ein Boot', 'Es regnet', 'Reise nach Ort a, 23 Std. 20 Min.']);
    // Vier Zeilen der Session wiegen etwas (die vergangene Stunde nicht) – eine steht nur in der Chronik.
    expect(back.more).toBe(1);
    expect(recapLines(sample(), 's1', 0)).toEqual({ lines: [], more: 4 });
  });

  it('steht nur, solange eine Session läuft und der Spielleiter in ihr noch nichts selbst festgehalten hat', () => {
    let log = sample();
    expect(tableRecap(log)).not.toBeNull();
    // Von selbst Entstandenes beendet den Rückblick nicht.
    log = addTime(log, stamp(1760), 60);
    expect(hasOwnLine(log, 's2')).toBe(false);
    expect(tableRecap(log)).not.toBeNull();
    const written = addNote(log, stamp(1770), 'Erste eigene Zeile');
    expect(hasOwnLine(written, 's2')).toBe(true);
    expect(tableRecap(written)).toBeNull();
    // Läuft keine Session, gibt es am Tisch keinen Rückblick.
    expect(tableRecap(endSession(log, 1800))).toBeNull();
  });

  it('lässt sich für die laufende Session ausblenden und zurückholen', () => {
    const log = sample();
    const hidden = hideRecap(log);
    expect(hidden.recapHidden).toBe('s2');
    expect(tableRecap(hidden)).toBeNull();
    expect(hideRecap(hidden)).toBe(hidden);
    expect(tableRecap(hideRecap(hidden, true))).not.toBeNull();
    // Die nächste Session zeigt ihn wieder von selbst.
    const next = startSession(addNote(hidden, stamp(1800), 'Etwas'), { id: 's3', now: 1900, realDate: '' });
    expect(tableRecap(next)?.session.id).toBe('s2');
  });

  it('gibt es keine frühere Session, gibt es keinen Rückblick', () => {
    expect(tableRecap(EMPTY_LOG)).toBeNull();
    expect(tableRecap(startSession(addNote(EMPTY_LOG, stamp(1), 'Nur eine Zeile'), { id: 's', now: 2, realDate: '' }))).toBeNull();
    expect(recap(sample(), 1)).toBeNull();
    // Eine leere frühere Session gibt einen Rückblick ohne Zeilen.
    const empty = startSession(startSession(EMPTY_LOG, { id: 'x', now: 1, realDate: '' }), { id: 'y', now: 2, realDate: '' });
    expect(tableRecap(empty)).toMatchObject({ lines: [], more: 0 });
  });

  it('gewichtet nach Art; Zeit, Uhren und Zurückgenommenes bleiben draußen', () => {
    const log = sample();
    const [before, meeting, time, promise, note, travel] = log.entries;
    expect([before, meeting, time, promise, note, travel].map((e) => lineWeight(e!))).toEqual([3, 3, 0, 5, 3, 4]);
    expect(lineWeight({ ...promise!, undone: true })).toBe(0);
    expect(lineWeight({ ...note!, mark: 'rest' })).toBe(0);
  });

  it('kennt die offenen Abmachungen', () => {
    const log = sample();
    const open = openPromises(log);
    expect(open.map((e) => e.text)).toEqual(['Person b verspricht ein Boot']);
    expect(openPromises(setEntryStatus(log, open[0]!.id, 'yes'))).toEqual([]);
  });
});

describe('Gedächtnis über eine Seite', () => {
  it('liest aus den Zeilen, wann sie zuletzt vorkam und was offen ist', () => {
    const log = sample();
    const mem = pageMemory(log, 'b');
    expect(mem).toMatchObject({ sessionsAgo: 1, open: 1, fate: null });
    expect(mem.last?.text).toBe('Person b verspricht ein Boot');
    expect(memoryFacts(mem)).toEqual(['zuletzt in der vorigen Session', '1 offene Abmachung', '„Person b verspricht ein Boot“']);
    expect(pageMemory(log, 'a')).toMatchObject({ sessionsAgo: 1, open: 0 });
    // Läuft keine Session, liegt die jüngste eine zurück.
    expect(pageMemory(endSession(addNote(log, stamp(1750), 'Person b winkt', 'b'), 1800), 'b').sessionsAgo).toBe(1);
  });

  it('nennt ein Schicksal zuerst und erfindet nichts', () => {
    let log = addNote(sample(), stamp(1800), 'Person b ist verschollen', null, { mark: 'fate', refs: [{ pageId: 'b', label: 'Person b' }] });
    log = addNote(log, stamp(1810), 'Niemand vermisst Person b', null, { refs: [{ pageId: 'b', label: 'Person b' }] });
    const facts = memoryFacts(pageMemory(log, 'b'));
    expect(facts).toEqual(['Schicksal: Person b ist verschollen', 'in dieser Session schon genannt', '1 offene Abmachung']);
    const none = pageMemory(log, 'fehlt');
    expect(none).toEqual({ last: null, sessionsAgo: null, open: 0, fate: null });
    expect(memoryFacts(none)).toEqual([]);
    // Eine Zeile ohne Session sagt nichts über „wann“.
    const loose = addNote(EMPTY_LOG, stamp(1), 'Person b', 'b');
    expect(pageMemory(loose, 'b')).toMatchObject({ sessionsAgo: null });
  });
});

describe('Suchen und Filtern', () => {
  const titleOf = (id: string) => (id === 'a' ? 'Ort a Hafenstadt' : id === 'b' ? 'Person b' : null);

  it('ordnet Zeilen einer Art, „Notiz“ oder dem zu, was von selbst entsteht', () => {
    const log = sample();
    expect(log.entries.map(filterKey)).toEqual(['note', 'meeting', 'time', 'promise', 'note', 'move']);
    expect(filterLabel('move')).toBe('Ortswechsel');
    expect(filterLabel('time')).toBe('Zeit');
    expect(filterLabel('note')).toBe('Notiz');
    expect(filterLabel('promise')).toBe('Abmachung');
  });

  it('zeigt als Marken die festen Arten, was vorkommt und was gewählt ist – in fester Reihenfolge', () => {
    expect(shownFilterKeys([])).toEqual(['note', 'meeting', 'change', 'promise', 'move', 'event']);
    const log = sample();
    expect(shownFilterKeys(log.entries)).toEqual(['note', 'meeting', 'change', 'promise', 'move', 'time', 'event']);
    expect(shownFilterKeys([], ['rumor', 'clock'])).toEqual(['note', 'meeting', 'change', 'rumor', 'promise', 'move', 'clock', 'event']);
  });

  it('baut den Suchtext aus Text, Art, Stand, Ort und den Titeln genannter Seiten', () => {
    const log = sample();
    const promise = log.entries[3]!;
    const travel = log.entries[5]!;
    const hay = lineHaystack(promise, titleOf);
    for (const word of searchWords('BOOT verspricht abmachung offen person')) expect(hay).toContain(word);
    expect(hay).not.toContain('pferd');
    expect(lineHaystack(travel, titleOf)).toContain('hafenstadt');
    expect(lineHaystack(travel, titleOf)).toContain('ortswechsel');
    // Der Ort, an dem die Zeile entstand, zählt mit.
    expect(lineHaystack({ ...promise, placeId: 'a' }, titleOf)).toContain('hafenstadt');
    expect(searchWords('  Zwei   Wörter ')).toEqual(['zwei', 'worter']);
  });

  it('bleibt mit Tausenden Zeilen schnell', () => {
    let log = EMPTY_LOG;
    for (let i = 0; i < 40; i++) {
      log = startSession(log, { id: `s${i}`, now: i * 1000, realDate: '' });
      for (let k = 0; k < 150; k++) log = addNote(log, stamp(i * 1000 + k), `Zeile ${k} von Session ${i}`);
    }
    const entries = log.entries;
    const t0 = performance.now();
    const infos = sessionInfos(log);
    const hay = entries.map((e) => lineHaystack(e, () => null));
    const words = searchWords('zeile 149');
    const hits = hay.filter((h) => words.every((w) => h.includes(w))).length;
    const ms = performance.now() - t0;
    expect(infos).toHaveLength(40);
    expect(infos.every((v) => v.lines.length === 150)).toBe(true);
    expect(hits).toBe(40);
    expect(last(log).text).toBe('Zeile 149 von Session 39');
    expect(ms).toBeLessThan(msLimit(500));
  });
});

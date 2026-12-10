import { describe, expect, it } from 'vitest';
import {
  BEFORE_FIRST, eveningInfos, eveningIsStale, eveningLines, eveningName, eveningOfEntry, filterActive, filterCounts, filterKey, filterLabel, lineHaystack, lineMatches,
  lineWeight, lookBack, memoryFacts, openPromises, pageMemory, realDateText, searchWords, tableWindow,
} from './chronicle';
import { addNote, addTime, addTravel, EMPTY_LOG, newEvening, setEntryStatus, setEveningTitle, type LogEntry, type SessionLog } from './sessionLog';

// Erfundene Welt: Seiten heißen „Ort a“, „Person b“.
let n = 0;
const stamp = (time: number, at = 0) => ({ id: `c${++n}`, time, at });
const at = (day: number) => new Date(2031, 2, day, 19).getTime();
const last = (log: SessionLog): LogEntry => log.entries[log.entries.length - 1] as LogEntry;

function sample(): SessionLog {
  let log = addNote(EMPTY_LOG, stamp(100), 'Zeile vor allem');
  log = newEvening(log, { id: 'abend1', time: 200, at: at(5) });
  log = addNote(log, stamp(210), 'Die Gruppe trifft Person b', null, { mark: 'meeting', refs: [{ pageId: 'b', label: 'Person b' }] });
  log = addTime(log, stamp(270), 60);
  log = addNote(log, stamp(280), 'Person b verspricht ein Boot', null, { mark: 'promise', refs: [{ pageId: 'b', label: 'Person b' }] });
  log = addNote(log, stamp(300), 'Es regnet');
  log = addTravel(log, stamp(1700), 1400, { pageId: 'a', title: 'Ort a' });
  log = newEvening(log, { id: 'abend2', time: 1700, at: at(12) });
  return log;
}

describe('Abende', () => {
  it('teilt die Mitschrift an den Trennzeilen und zählt mit', () => {
    const log = sample();
    const infos = eveningInfos(log);
    expect(infos.map((v) => [v.id, v.number, v.to - v.from, v.own])).toEqual([
      [BEFORE_FIRST, 0, 1, 1],
      ['abend1', 1, 5, 3],
      ['abend2', 2, 0, 0],
    ]);
    expect(infos[1]).toMatchObject({ start: 210, end: 1700, realAt: at(5), title: '' });
    expect(infos[2]).toMatchObject({ start: null, end: null });
    expect(eveningLines(log, infos[1]!).map((e) => e.time)).toEqual([210, 270, 280, 300, 1700]);
    expect(eveningInfos(EMPTY_LOG)).toEqual([]);
  });

  it('nennt Abende beim Namen und findet den Abend einer Zeile', () => {
    const log = setEveningTitle(sample(), 'abend1', 'Das Boot');
    const infos = eveningInfos(log);
    expect(infos.map(eveningName)).toEqual(['Vor dem ersten Abend', 'Abend 1 – Das Boot', 'Abend 2']);
    expect(eveningOfEntry(infos, log, log.entries[0]!.id)?.id).toBe(BEFORE_FIRST);
    expect(eveningOfEntry(infos, log, log.entries[3]!.id)?.id).toBe('abend1');
    expect(eveningOfEntry(infos, log, 'abend2')?.id).toBe('abend2');
    expect(eveningOfEntry(infos, log, 'fehlt')).toBeNull();
    expect(realDateText(at(5))).toBe('5. 3. 2031');
    expect(realDateText(null)).toBe('');
    expect(realDateText(0)).toBe('');
  });
});

describe('Rückblick', () => {
  it('wählt die gewichtigsten Zeilen des vorigen Abends, in seiner Reihenfolge', () => {
    const back = lookBack(sample(), 3)!;
    expect(back.evening.id).toBe('abend1');
    expect(back.due).toBe(true);
    expect(back.lines.map((e) => e.text)).toEqual(['Person b verspricht ein Boot', 'Es regnet', 'Reise nach Ort a, 23 Std. 20 Min.']);
    expect(back.more).toBe(2);
  });

  it('drängt sich nicht mehr auf, sobald der Abend eine eigene Zeile hat – von selbst Entstandenes zählt nicht', () => {
    let log = addTime(sample(), stamp(1760), 60);
    expect(lookBack(log)!.due).toBe(true);
    log = addNote(log, stamp(1770), 'Es geht los');
    expect(lookBack(log)!.due).toBe(false);
    expect(lookBack(log)!.evening.id).toBe('abend1');
  });

  it('gibt es keinen früheren Abend mit Zeilen, gibt es keinen Rückblick', () => {
    expect(lookBack(EMPTY_LOG)).toBeNull();
    expect(lookBack(addNote(EMPTY_LOG, stamp(1), 'Nur eine Zeile'))).toBeNull();
    const empty = newEvening(newEvening(EMPTY_LOG, stamp(1)), stamp(2));
    expect(lookBack(empty)).toBeNull();
  });

  it('gewichtet nach Art; Zeit, Uhren und Zurückgenommenes bleiben draußen', () => {
    const log = sample();
    const [before, meeting, time, promise, note, travel] = log.entries.filter((e) => e.kind !== 'evening');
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

  it('merkt, wenn die letzte Zeile lange her ist', () => {
    const log = addNote(EMPTY_LOG, stamp(1, at(5)), 'Zeile');
    expect(eveningIsStale(log, at(5) + 2 * 3_600_000)).toBe(false);
    expect(eveningIsStale(log, at(6))).toBe(true);
    expect(eveningIsStale(newEvening(log, stamp(2, at(5))), at(9))).toBe(false);
    expect(eveningIsStale(EMPTY_LOG, at(9))).toBe(false);
    expect(eveningIsStale(addNote(EMPTY_LOG, stamp(1, 0), 'Ohne Datum'), at(9))).toBe(false);
  });
});

describe('Gedächtnis über eine Seite', () => {
  it('liest aus den Zeilen, wann sie zuletzt vorkam und was offen ist', () => {
    const log = sample();
    const mem = pageMemory(log, 'b');
    expect(mem).toMatchObject({ eveningsAgo: 1, open: 1, fate: null });
    expect(mem.last?.text).toBe('Person b verspricht ein Boot');
    expect(memoryFacts(mem)).toEqual(['zuletzt am vorigen Abend', '1 offene Abmachung', '„Person b verspricht ein Boot“']);
    expect(pageMemory(log, 'a')).toMatchObject({ eveningsAgo: 1, open: 0 });
  });

  it('nennt ein Schicksal zuerst und erfindet nichts', () => {
    let log = addNote(sample(), stamp(1800), 'Person b ist verschollen', null, { mark: 'fate', refs: [{ pageId: 'b', label: 'Person b' }] });
    log = addNote(log, stamp(1810), 'Niemand vermisst Person b', null, { refs: [{ pageId: 'b', label: 'Person b' }] });
    const facts = memoryFacts(pageMemory(log, 'b'));
    expect(facts).toEqual(['Schicksal: Person b ist verschollen', 'heute Abend schon genannt', '1 offene Abmachung']);
    const none = pageMemory(log, 'fehlt');
    expect(none).toEqual({ last: null, eveningsAgo: null, open: 0, fate: null });
    expect(memoryFacts(none)).toEqual([]);
  });
});

describe('Suchen und Filtern', () => {
  const titleOf = (id: string) => (id === 'a' ? 'Ort a Hafenstadt' : id === 'b' ? 'Person b' : null);

  it('ordnet Zeilen einer Art, „Notiz“ oder „von selbst“ zu', () => {
    const log = sample();
    expect(log.entries.map(filterKey)).toEqual(['note', 'auto', 'meeting', 'auto', 'promise', 'note', 'auto', 'auto']);
    expect(filterCounts(log.entries)).toEqual([
      { key: 'note', count: 2 },
      { key: 'auto', count: 2 },
      { key: 'promise', count: 1 },
      { key: 'meeting', count: 1 },
    ]);
    expect(filterLabel('auto')).toBe('Von selbst');
    expect(filterLabel('promise')).toBe('Abmachung');
  });

  it('sucht im Text, in der Art, im Stand und in den Titeln genannter Seiten', () => {
    const log = sample();
    const promise = log.entries[4]!;
    const travel = log.entries[6]!;
    const hay = lineHaystack(promise, titleOf);
    const f = (query: string, keys: string[] = []) => ({ words: searchWords(query), keys: new Set(keys) as never });
    expect(lineMatches(promise, hay, f('boot'))).toBe(true);
    expect(lineMatches(promise, hay, f('BOOT verspricht'))).toBe(true);
    expect(lineMatches(promise, hay, f('abmachung offen'))).toBe(true);
    expect(lineMatches(promise, hay, f('boot pferd'))).toBe(false);
    expect(lineMatches(promise, hay, f('', ['promise']))).toBe(true);
    expect(lineMatches(promise, hay, f('boot', ['meeting']))).toBe(false);
    expect(lineMatches(travel, lineHaystack(travel, titleOf), f('hafenstadt'))).toBe(true);
    expect(lineMatches(log.entries[1]!, lineHaystack(log.entries[1]!, titleOf), f('abend'))).toBe(false);
    expect(filterActive(f(''))).toBe(false);
    expect(filterActive(f('x'))).toBe(true);
    expect(filterActive(f('', ['auto']))).toBe(true);
    expect(searchWords('  Zwei   Wörter ')).toEqual(['zwei', 'worter']);
  });
});

describe('Ausschnitt am Spieltisch', () => {
  it('zeigt den laufenden Abend ab seiner Trennzeile', () => {
    const log = sample();
    expect(tableWindow(log)).toBe(7);
    expect(tableWindow(addNote(log, stamp(1800), 'Neu'))).toBe(7);
    expect(tableWindow(EMPTY_LOG)).toBe(0);
  });

  it('begrenzt sehr lange Abende und holt Früheres auf Wunsch dazu', () => {
    let log = EMPTY_LOG;
    for (let i = 0; i < 500; i++) log = addNote(log, stamp(i), `Zeile ${i}`);
    expect(tableWindow(log)).toBe(300);
    expect(tableWindow(log, 200, 200)).toBe(100);
    expect(tableWindow(log, 200, 9999)).toBe(0);
    expect(tableWindow(sample(), 200, 3)).toBe(4);
  });

  it('bleibt mit Tausenden Zeilen schnell', () => {
    let entries: LogEntry[] = [];
    let log = EMPTY_LOG;
    for (let i = 0; i < 40; i++) {
      log = newEvening(log, stamp(i * 1000, at(1) + i));
      for (let k = 0; k < 150; k++) log = addNote(log, stamp(i * 1000 + k), `Zeile ${k} von Abend ${i}`);
    }
    entries = log.entries;
    const t0 = performance.now();
    const infos = eveningInfos(log);
    const hay = entries.map((e) => lineHaystack(e, () => null));
    const f = { words: searchWords('zeile 149'), keys: new Set<never>() };
    const hits = entries.filter((e, i) => lineMatches(e, hay[i]!, f)).length;
    const ms = performance.now() - t0;
    expect(infos).toHaveLength(40);
    expect(hits).toBe(40);
    expect(last(log).text).toBe('Zeile 149 von Abend 39');
    expect(ms).toBeLessThan(500);
  });
});

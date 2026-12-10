import { describe, expect, it } from 'vitest';
import { MINUTES_PER_DAY, dayIndexOfDate, fromDayIndex, newCalendar, type CalendarDef } from './calendar';
import {
  EMPTY_EVENTS,
  addEvent,
  agenda,
  changeEvent,
  cleanEvent,
  clockToMinute,
  dayMarks,
  dayOfDate,
  eventAtPlace,
  eventPageDraft,
  eventWhen,
  eventsOfPage,
  eventsOnDay,
  firstOccurrence,
  eventsAtPlaces,
  keepEventDates,
  limitAgenda,
  linkEventPage,
  newEvent,
  nextOccurrence,
  occurrenceDayText,
  occurrenceText,
  occurrences,
  pruneEventRefs,
  removeEvent,
  repeatText,
  restoreEvent,
  reviveEvents,
  relativeDay,
  sameDateNextYear,
  startedEvents,
  upcomingEvents,
  type IsWithin,
} from './events';

/** Zwölf Monate zu 30 Tagen, Woche zu sieben Tagen. */
const plain = newCalendar();

/** Ungleiche Monate, Schalttag im zweiten Monat, Woche zu fünf Tagen. */
const odd: CalendarDef = {
  name: 'Probe',
  months: [
    { name: 'Erster', days: 31, leapDays: 0 },
    { name: 'Zweiter', days: 28, leapDays: 1 },
    { name: 'Dritter', days: 20, leapDays: 0 },
  ],
  weekdays: ['A', 'B', 'C', 'D', 'E'],
  leapRule: 'gregorian',
  weekdayAnchor: { day: 0, weekday: 0 },
  eras: [],
  moons: [],
};

const date = (cal: CalendarDef, year: number, month: number, day: number) => dayIndexOfDate(cal, { year, month, day });
const starts = (cal: CalendarDef, e: ReturnType<typeof newEvent>, from: number, to: number) => occurrences(cal, e, from, to).map((o) => o.start);
const parts = (cal: CalendarDef, dayIndex: number) => {
  const d = fromDayIndex(cal, dayIndex);
  return [d.year, d.month, d.day];
};

describe('Ereignisse: anlegen und ändern', () => {
  it('legt ein Ereignis mit Vorgaben an', () => {
    expect(newEvent('a', 10)).toEqual({ id: 'a', title: '', day: 10, minute: null, days: 1, repeat: 'none', until: null, placeId: null, pageId: null, note: '' });
  });

  it('bringt Zahlen in gültige Form', () => {
    const e = cleanEvent({ ...newEvent('a', 10), day: -3.4, minute: 5000, days: 0, until: -9 });
    expect(e).toMatchObject({ day: 0, minute: MINUTES_PER_DAY - 1, days: 1, until: 0 });
    expect(cleanEvent({ ...newEvent('a', 10), until: 4 }).until).toBe(10);
    expect(cleanEvent({ ...newEvent('a', 10), days: Number.NaN }).days).toBe(1);
  });

  it('fügt an, ändert, entfernt und legt zurück', () => {
    const a = newEvent('a', 1, { title: 'Eins' });
    const b = newEvent('b', 2, { title: 'Zwei' });
    let list = addEvent(addEvent(EMPTY_EVENTS, a), b);
    expect(list.map((e) => e.id)).toEqual(['a', 'b']);
    expect(EMPTY_EVENTS).toEqual([]);
    list = changeEvent(list, 'a', { days: 3, minute: 600 });
    expect(list[0]).toMatchObject({ days: 3, minute: 600, title: 'Eins' });
    expect(changeEvent(list, 'fehlt', { days: 9 })).toBe(list);
    expect(addEvent(list, { ...a, title: 'Neu' }).map((e) => e.title)).toEqual(['Neu', 'Zwei']);
    const without = removeEvent(list, 'a');
    expect(without.map((e) => e.id)).toEqual(['b']);
    expect(removeEvent(without, 'a')).toBe(without);
    expect(restoreEvent(without, list[0]!, 0).map((e) => e.id)).toEqual(['a', 'b']);
    expect(restoreEvent(list, list[0]!, 0).map((e) => e.id)).toEqual(['a', 'b']);
  });



  it('verbindet die eigene Seite und schlägt Titel und Stelle vor', () => {
    const e = newEvent('a', 1, { title: ' Markttag ', placeId: 'ort' });
    expect(eventPageDraft(e)).toEqual({ title: 'Markttag', parentId: 'ort' });
    expect(linkEventPage([e], 'a', 's')[0]?.pageId).toBe('s');
    expect(linkEventPage(linkEventPage([e], 'a', 's'), 'a', null)[0]?.pageId).toBe(null);
  });

  it('lässt beim endgültigen Löschen einer Seite das Ereignis stehen und nimmt nur den Verweis auf seine Seite', () => {
    const list = [newEvent('a', 1, { title: 'A', placeId: 'ort', pageId: 's' }), newEvent('b', 2, { title: 'B', pageId: 'x' })];
    const pruned = pruneEventRefs(list, ['ort', 'x']);
    expect(pruned).toHaveLength(2);
    expect(pruned[1]).toMatchObject({ title: 'B', pageId: null });
    expect(pruneEventRefs(list, ['anderes'])).toBe(list);
  });

  it('behält den Ort eines Ereignisses, wenn dessen Seite endgültig gelöscht wird – es gilt dann nicht plötzlich überall', () => {
    const list = [newEvent('a', 1, { title: 'A', placeId: 'ort', pageId: 's' }), newEvent('b', 2, { title: 'B', placeId: 'gasse' }), newEvent('c', 3, { title: 'C' })];
    const pruned = pruneEventRefs(list, ['ort', 'gasse']);
    // Nur Orte fallen weg: nichts ändert sich an den Ereignissen.
    expect(pruned).toBe(list);
    expect(pruned[0]).toMatchObject({ placeId: 'ort', pageId: 's' });
    const nowhere = () => false;
    expect(eventAtPlace(pruned[0]!, 'anderswo', nowhere)).toBe(false);
    expect(eventAtPlace(pruned[0]!, null, nowhere)).toBe(false);
    expect(eventAtPlace(pruned[2]!, 'anderswo', nowhere)).toBe(true);
  });

  it('zählt, wie viele Ereignisse an Seiten stattfinden, die endgültig gelöscht werden sollen', () => {
    const list = [newEvent('a', 1, { placeId: 'ort' }), newEvent('b', 2, { placeId: 'gasse' }), newEvent('c', 3, { pageId: 'ort' }), newEvent('d', 4)];
    expect(eventsAtPlaces(list, ['ort', 'gasse'])).toBe(2);
    expect(eventsAtPlaces(list, ['ort'])).toBe(1);
    expect(eventsAtPlaces(list, ['fremd'])).toBe(0);
  });
});

describe('Ereignisse: einlesen', () => {
  it('liest eine Liste oder ein Objekt mit Liste', () => {
    const list = [newEvent('a', 3, { title: 'A', repeat: 'year', until: 900, days: 2, minute: 60, placeId: 'p', pageId: 's', note: 'n' })];
    expect(reviveEvents(JSON.parse(JSON.stringify(list)))).toEqual(list);
    expect(reviveEvents({ events: list })).toEqual(list);
  });

  it('verträgt Fehlendes und Unbrauchbares', () => {
    expect(reviveEvents(null)).toEqual([]);
    expect(reviveEvents('x')).toEqual([]);
    expect(reviveEvents({})).toEqual([]);
    const got = reviveEvents([
      { id: 'a', day: 5 },
      { id: 'a', day: 6 },
      { id: '', day: 6 },
      { day: 6 },
      { id: 'b' },
      7,
      null,
      { id: 'c', day: 2.6, days: -4, minute: 'früh', repeat: 'täglich', until: 1, placeId: '', pageId: 9, title: 4, note: null },
    ]);
    expect(got).toEqual([newEvent('a', 5), newEvent('c', 3, { until: 3 })]);
  });
});

describe('Ereignisse: Eintreten', () => {
  it('einmalig: nur an seinen Tagen', () => {
    const e = newEvent('a', 100, { days: 3 });
    expect(occurrences(plain, e, 0, 99)).toEqual([]);
    expect(occurrences(plain, e, 102, 200)).toEqual([{ event: e, start: 100, end: 102 }]);
    expect(occurrences(plain, e, 103, 200)).toEqual([]);
    expect(occurrences(plain, e, 50, 40)).toEqual([]);
    // Ein Ende gilt nur für Wiederholungen.
    expect(starts(plain, { ...e, until: 100 }, 0, 500)).toEqual([100]);
  });

  it('jede Woche: so lang wie die Woche des Kalenders', () => {
    const e = newEvent('a', 10, { repeat: 'week' });
    expect(starts(plain, e, 0, 40)).toEqual([10, 17, 24, 31, 38]);
    expect(starts(plain, e, 18, 24)).toEqual([24]);
    expect(starts(odd, e, 0, 26)).toEqual([10, 15, 20, 25]);
    expect(starts(plain, { ...e, until: 24 }, 0, 100)).toEqual([10, 17, 24]);
    expect(starts(plain, { ...e, until: 23 }, 0, 100)).toEqual([10, 17]);
  });

  it('jeden Monat: gleicher Tag, sonst der letzte Tag des Monats', () => {
    const e = newEvent('a', date(odd, 1, 0, 31), { repeat: 'month' });
    const got = starts(odd, e, 0, date(odd, 2, 0, 31)).map((d) => parts(odd, d));
    expect(got).toEqual([
      [1, 0, 31],
      [1, 1, 28],
      [1, 2, 20],
      [2, 0, 31],
    ]);
    // Im Schaltjahr hat der zweite Monat 29 Tage.
    expect(starts(odd, e, date(odd, 4, 1, 1), date(odd, 4, 1, 29)).map((d) => parts(odd, d))).toEqual([[4, 1, 29]]);
    // Vor dem ersten Tag gibt es nichts.
    expect(starts(odd, newEvent('b', date(odd, 3, 1, 5), { repeat: 'month' }), 0, date(odd, 3, 1, 4))).toEqual([]);
  });

  it('jedes Jahr: gleicher Monat und Tag, Schalttag weicht auf den letzten Tag aus', () => {
    const leapDay = newEvent('a', date(odd, 4, 1, 29), { repeat: 'year' });
    const got = starts(odd, leapDay, 0, date(odd, 8, 2, 20)).map((d) => parts(odd, d));
    expect(got).toEqual([
      [4, 1, 29],
      [5, 1, 28],
      [6, 1, 28],
      [7, 1, 28],
      [8, 1, 29],
    ]);
    const e = newEvent('b', date(plain, 700, 3, 17), { repeat: 'year', until: date(plain, 702, 3, 17) });
    expect(starts(plain, e, 0, date(plain, 710, 0, 1)).map((d) => parts(plain, d))).toEqual([
      [700, 3, 17],
      [701, 3, 17],
      [702, 3, 17],
    ]);
  });

  it('mehrtägige zählen an jedem ihrer Tage, auch über eine Monatsgrenze', () => {
    const e = newEvent('a', date(plain, 700, 0, 29), { days: 4, repeat: 'year' });
    const inNextMonth = date(plain, 701, 1, 2);
    expect(eventsOnDay(plain, [e], inNextMonth)).toEqual([{ event: e, start: date(plain, 701, 0, 29), end: inNextMonth }]);
    expect(eventsOnDay(plain, [e], inNextMonth + 1)).toEqual([]);
  });

  it('nennt das nächste und das erste Eintreten', () => {
    const once = newEvent('a', 100, { days: 2 });
    expect(nextOccurrence(plain, once, 0)?.start).toBe(100);
    expect(nextOccurrence(plain, once, 101)?.start).toBe(100);
    expect(nextOccurrence(plain, once, 102)).toBe(null);
    expect(firstOccurrence(once)).toEqual({ event: once, start: 100, end: 101 });
    const yearly = newEvent('b', 100, { repeat: 'year' });
    expect(nextOccurrence(plain, yearly, 101)?.start).toBe(460);
    expect(nextOccurrence(plain, { ...yearly, until: 300 }, 101)).toBe(null);
    expect(eventWhen(plain, once, 50)).toEqual({ occurrence: firstOccurrence(once), past: false });
    expect(eventWhen(plain, once, 500)).toEqual({ occurrence: firstOccurrence(once), past: true });
    expect(eventWhen(plain, yearly, 101).occurrence.start).toBe(460);
    const leapDay = newEvent('c', date(odd, 4, 1, 29), { repeat: 'year' });
    expect(parts(odd, nextOccurrence(odd, leapDay, date(odd, 4, 2, 1))?.start ?? 0)).toEqual([5, 1, 28]);
  });

  it('sortiert einen Tag: früher Begonnenes, dann ganztägig, dann nach Uhrzeit', () => {
    const list = [
      newEvent('spät', 50, { title: 'Spät', minute: 1200 }),
      newEvent('früh', 50, { title: 'Früh', minute: 300 }),
      newEvent('ganz', 50, { title: 'Ganz' }),
      newEvent('läuft', 48, { title: 'Läuft', days: 5 }),
    ];
    expect(eventsOnDay(plain, list, 50).map((o) => o.event.id)).toEqual(['läuft', 'ganz', 'früh', 'spät']);
  });
});

describe('Ereignisse: Monatsansicht', () => {
  it('hält mehrtägige über alle Tage in derselben Zeile', () => {
    const long = newEvent('lang', 10, { title: 'Lang', days: 4 });
    const short = newEvent('kurz', 11, { title: 'Kurz' });
    const later = newEvent('danach', 14, { title: 'Danach' });
    const marks = dayMarks(plain, [short, later, long], 0, 29);
    expect(marks.get(10)).toEqual([{ occurrence: { event: long, start: 10, end: 13 }, lane: 0, first: true, last: false }]);
    expect(marks.get(11)?.map((m) => [m.occurrence.event.id, m.lane, m.first, m.last])).toEqual([
      ['lang', 0, false, false],
      ['kurz', 1, true, true],
    ]);
    expect(marks.get(13)?.map((m) => [m.occurrence.event.id, m.lane, m.last])).toEqual([['lang', 0, true]]);
    // Ist die Zeile wieder frei, wird sie neu belegt.
    expect(marks.get(14)?.map((m) => [m.occurrence.event.id, m.lane])).toEqual([['danach', 0]]);
    expect(marks.has(9)).toBe(false);
  });

  it('zeigt am Rand nur die Tage im Ausschnitt', () => {
    const e = newEvent('a', 8, { days: 5 });
    const marks = dayMarks(plain, [e], 10, 20);
    expect([...marks.keys()]).toEqual([10, 11, 12]);
    expect(marks.get(10)?.[0]).toMatchObject({ first: false, last: false });
    expect(marks.get(12)?.[0]).toMatchObject({ last: true });
  });

  it('zeigt Wiederholungen an jedem Eintreten', () => {
    const e = newEvent('a', 3, { repeat: 'week' });
    expect([...dayMarks(plain, [e], 0, 29).keys()]).toEqual([3, 10, 17, 24]);
  });
});

describe('Ereignisse: Ort und Anstehendes', () => {
  // Erfundener Baum: land > stadt > viertel; dorf steht für sich.
  const parents: Record<string, string | undefined> = { viertel: 'stadt', stadt: 'land' };
  const isWithin: IsWithin = (placeId, ancestorId) => {
    for (let cur: string | undefined = placeId; cur !== undefined; cur = parents[cur]) if (cur === ancestorId) return true;
    return false;
  };

  it('zählt ohne Ort immer, mit Ort nur dort oder darunter', () => {
    const free = newEvent('a', 1);
    const city = newEvent('b', 1, { placeId: 'stadt' });
    expect(eventAtPlace(free, null, isWithin)).toBe(true);
    expect(eventAtPlace(free, 'dorf', isWithin)).toBe(true);
    expect(eventAtPlace(city, 'stadt', isWithin)).toBe(true);
    expect(eventAtPlace(city, 'viertel', isWithin)).toBe(true);
    expect(eventAtPlace(city, 'land', isWithin)).toBe(false);
    expect(eventAtPlace(city, 'dorf', isWithin)).toBe(false);
    expect(eventAtPlace(city, null, isWithin)).toBe(false);
  });

  const now = 100 * MINUTES_PER_DAY + 12 * 60;
  const list = [
    newEvent('fest', 99, { title: 'Fest', days: 3, placeId: 'stadt' }),
    newEvent('abend', 100, { title: 'Abend', minute: 18 * 60 }),
    newEvent('morgen', 100, { title: 'Morgen', minute: 6 * 60 }),
    newEvent('heute', 100, { title: 'Heute' }),
    newEvent('bald', 103, { title: 'Bald', placeId: 'land' }),
    newEvent('fern', 108, { title: 'Fern' }),
    newEvent('dorf', 101, { title: 'Im Dorf', placeId: 'dorf' }),
    newEvent('vorbei', 90, { title: 'Vorbei' }),
    newEvent('woche', 87, { title: 'Woche', repeat: 'week' }),
  ];

  it('trennt Laufendes von Anstehendem und folgt Zeit und Ort', () => {
    const got = upcomingEvents(plain, list, now, 7, 'viertel', isWithin);
    expect(got.running.map((o) => o.event.id)).toEqual(['fest', 'heute', 'morgen']);
    expect(got.upcoming.map((o) => o.event.id)).toEqual(['abend', 'woche', 'bald']);
    expect(got.upcoming[1]?.start).toBe(101);
    expect(got.elsewhere).toBe(1);
  });

  it('reicht so weit wie eingestellt; 0 heißt nur heute', () => {
    expect(upcomingEvents(plain, list, now, 8, 'viertel', isWithin).upcoming.map((o) => o.event.id)).toEqual(['abend', 'woche', 'bald', 'fern', 'woche']);
    const today = upcomingEvents(plain, list, now, 0, 'viertel', isWithin);
    expect(today.upcoming.map((o) => o.event.id)).toEqual(['abend']);
    expect(today.running).toHaveLength(3);
  });

  it('zeigt an einem anderen Ort nur, was dort oder überall gilt', () => {
    const got = upcomingEvents(plain, list, now, 7, 'dorf', isWithin);
    expect(got.running.map((o) => o.event.id)).toEqual(['heute', 'morgen']);
    expect(got.upcoming.map((o) => o.event.id)).toEqual(['abend', 'dorf', 'woche']);
    expect(got.elsewhere).toBe(2);
    const nowhere = upcomingEvents(plain, list, now, 7, null, isWithin);
    expect(nowhere.upcoming.map((o) => o.event.id)).toEqual(['abend', 'woche']);
    expect(nowhere.elsewhere).toBe(3);
  });

  it('rechnet die Fläche am Tisch: Laufendes mit Stand, Anstehendes nach Tagen', () => {
    const got = agenda(plain, list, now, 7, 'viertel', isWithin);
    expect(got.running.map((i) => [i.occurrence.event.id, i.detail])).toEqual([
      ['fest', 'Tag 2 von 3'],
      ['heute', 'heute'],
      ['morgen', 'seit 06:00'],
    ]);
    expect(got.days.map((d) => [d.label, d.day, d.items.map((i) => i.occurrence.event.id).join(',')])).toEqual([
      ['heute', 100, 'abend'],
      ['morgen', 101, 'woche'],
      ['in 3 Tagen', 103, 'bald'],
    ]);
    expect(got.days[0]?.items[0]).toMatchObject({ clock: '18:00', detail: '', here: true });
    expect(got.days[1]?.items[0]?.clock).toBe('');
    expect(got.hidden).toBe(1);
  });

  it('zeigt auf Wunsch auch andere Orte – bezeichnet, nicht versteckt', () => {
    const got = agenda(plain, list, now, 7, 'viertel', isWithin, true);
    expect(got.hidden).toBe(0);
    expect(got.days[1]?.items.map((i) => [i.occurrence.event.id, i.here])).toEqual([
      ['dorf', false],
      ['woche', true],
    ]);
    // Ohne Ort der Gruppe zählt nur, was keinen Ort hat; der Rest wird gezählt.
    const nowhere = agenda(plain, list, now, 7, null, isWithin);
    expect(nowhere.running.map((i) => i.occurrence.event.id)).toEqual(['heute', 'morgen']);
    expect(nowhere.hidden).toBe(3);
    expect(agenda(plain, [], now, 7, null, isWithin)).toEqual({ running: [], days: [], hidden: 0 });
  });

  it('nennt bei Mehrtägigem die Dauer und am ersten Tag die Uhrzeit', () => {
    const long = [newEvent('m', 102, { title: 'Markt', days: 3, minute: 9 * 60 })];
    const ahead = agenda(plain, long, now, 7, null, isWithin);
    expect(ahead.days[0]?.label).toBe('in 2 Tagen');
    expect(ahead.days[0]?.items[0]).toMatchObject({ clock: '09:00', detail: `3 Tage, bis ${occurrenceText(plain, { event: newEvent('x', 104), start: 104, end: 104 })}` });
    const first = agenda(plain, long, 102 * MINUTES_PER_DAY + 10 * 60, 7, null, isWithin);
    expect(first.running[0]?.detail).toBe('seit 09:00 · Tag 1 von 3');
    expect(agenda(plain, long, 104 * MINUTES_PER_DAY, 7, null, isWithin).running[0]?.detail).toBe('Tag 3 von 3');
    expect(agenda(plain, long, 105 * MINUTES_PER_DAY, 7, null, isWithin).running).toEqual([]);
    expect([relativeDay(0), relativeDay(1), relativeDay(9)]).toEqual(['heute', 'morgen', 'in 9 Tagen']);
  });

  it('kürzt eine lange Vorschau auf die frühesten Zeilen und sagt, wie viele fehlen', () => {
    // Jede Woche ein Markt, dazu eines, das gerade läuft: 52 Wochen voraus.
    const many = [newEvent('lauf', 100, { title: 'Läuft' }), newEvent('w', 101, { title: 'Markt', repeat: 'week' })];
    const full = agenda(plain, many, now, 364, null, isWithin);
    const total = full.running.length + full.days.reduce((n, d) => n + d.items.length, 0);
    expect(total).toBe(53);
    expect(limitAgenda(full, 200)).toEqual({ agenda: full, left: 0 });
    expect(limitAgenda(full, 200).agenda).toBe(full);
    const cut = limitAgenda(full, 10);
    expect(cut.left).toBe(43);
    expect(cut.agenda.running).toHaveLength(1);
    expect(cut.agenda.days.map((d) => d.day)).toEqual(full.days.slice(0, 9).map((d) => d.day));
    expect(cut.agenda.hidden).toBe(full.hidden);
    // Ein Tag mit mehreren Zeilen wird mitten im Tag gekürzt; Laufendes kommt zuerst.
    const day: typeof full = { running: full.running, days: [{ day: 101, label: 'morgen', items: [full.days[0]!.items[0]!, full.days[1]!.items[0]!, full.days[2]!.items[0]!] }], hidden: 2 };
    const part = limitAgenda(day, 3);
    expect(part.agenda.days[0]?.items).toHaveLength(2);
    expect(part.left).toBe(1);
    expect(limitAgenda(day, 1).agenda).toEqual({ running: full.running, days: [], hidden: 2 });
    expect(limitAgenda(day, 0).left).toBe(4);
  });

  it('findet, was in einer vergangenen Zeitspanne am Ort begonnen hat', () => {
    const day = MINUTES_PER_DAY;
    const ids = (from: number, to: number, place: string | null) => startedEvents(plain, list, from, to, place, isWithin).map((o) => o.event.id);
    expect(ids(now, now + day, 'viertel')).toEqual(['abend', 'woche']);
    expect(ids(now, now + day, 'dorf')).toEqual(['abend', 'dorf', 'woche']);
    // Der Beginn selbst zählt am Ende der Spanne, nicht an ihrem Anfang.
    expect(ids(now, 100 * day + 18 * 60, null)).toEqual(['abend']);
    expect(ids(100 * day + 18 * 60, 100 * day + 19 * 60, null)).toEqual([]);
    expect(ids(now, now, 'viertel')).toEqual([]);
    expect(ids(now + day, now, 'viertel')).toEqual([]);
    // Ein langer Sprung: Wiederholtes nur einmal, mit dem jüngsten Beginn.
    const far = startedEvents(plain, list, now, 120 * day, 'viertel', isWithin);
    expect(far.map((o) => [o.event.id, o.start])).toEqual([['abend', 100], ['bald', 103], ['fern', 108], ['woche', 115]]);
  });
});

describe('Ereignisse: Seiten und Anzeige', () => {
  it('findet Ereignisse einer Seite über Ort oder Verweis', () => {
    const list = [
      newEvent('c', 30, { title: 'C', pageId: 'seite' }),
      newEvent('a', 10, { title: 'A', placeId: 'seite' }),
      newEvent('x', 5, { title: 'X', placeId: 'anders' }),
      newEvent('b', 10, { title: 'B', placeId: 'seite', pageId: 'seite', minute: 60 }),
    ];
    expect(eventsOfPage(list, 'seite').map((e) => e.id)).toEqual(['a', 'b', 'c']);
    expect(eventsOfPage(list, 'leer')).toEqual([]);
  });

  it('schreibt Tag, Uhrzeit und Dauer aus', () => {
    const day = date(plain, 701, 2, 17);
    expect(occurrenceText(plain, firstOccurrence(newEvent('a', day)))).toBe('17. Monat 3 701');
    expect(occurrenceText(plain, firstOccurrence(newEvent('a', day, { minute: 18 * 60 + 5 })))).toBe('17. Monat 3 701, 18:05');
    expect(occurrenceText(plain, firstOccurrence(newEvent('a', day, { days: 3 })))).toBe('17. – 19. Monat 3 701');
    expect(occurrenceText(plain, firstOccurrence(newEvent('a', date(plain, 701, 2, 29), { days: 3 })))).toBe('29. Monat 3 – 1. Monat 4 701');
    expect(occurrenceText(plain, firstOccurrence(newEvent('a', date(plain, 701, 11, 30), { days: 2 })))).toBe('30. Monat 12 701 – 1. Monat 1 702');
  });

  it('schreibt die Wiederholung aus', () => {
    expect(repeatText(plain, newEvent('a', 5))).toBe('');
    expect(repeatText(plain, newEvent('a', 5, { repeat: 'week' }))).toBe('Jede Woche');
    expect(repeatText(plain, newEvent('a', 5, { repeat: 'year', until: date(plain, 705, 0, 3) }))).toBe('Jedes Jahr bis 3. Monat 1 705');
  });

  it('behält das Datum, wenn sich der Kalender ändert', () => {
    const longer: CalendarDef = { ...plain, months: plain.months.map((m, i) => (i === 0 ? { ...m, days: 40 } : m)) };
    const list = [newEvent('a', date(plain, 3, 4, 12), { repeat: 'year', until: date(plain, 9, 4, 12) }), newEvent('b', date(plain, 1, 0, 5))];
    const moved = keepEventDates(list, plain, longer);
    expect(parts(longer, moved[0]!.day)).toEqual([3, 4, 12]);
    expect(parts(longer, moved[0]!.until ?? 0)).toEqual([9, 4, 12]);
    expect(moved[1]).toBe(list[1]);
    expect(keepEventDates(list, plain, plain)).toBe(list);
  });

  it('sagt, was an einem Tag dazu gehört', () => {
    const timed = firstOccurrence(newEvent('a', 10, { minute: 18 * 60, days: 3 }));
    expect(occurrenceDayText(timed, 10)).toBe('18:00 · Tag 1 von 3');
    expect(occurrenceDayText(timed, 11)).toBe('Tag 2 von 3');
    expect(occurrenceDayText(firstOccurrence(newEvent('a', 10)), 10)).toBe('');
  });

  it('liest eingegebene Daten und Uhrzeiten', () => {
    expect(parts(odd, dayOfDate(odd, { year: 3, month: 1, day: 31 }))).toEqual([3, 1, 28]);
    expect(parts(odd, dayOfDate(odd, { year: 0, month: 9, day: 0 }))).toEqual([1, 2, 1]);
    expect(parts(odd, sameDateNextYear(odd, date(odd, 4, 1, 29)))).toEqual([5, 1, 28]);
    expect(clockToMinute('18:05')).toBe(1085);
    expect(clockToMinute('7.30')).toBe(450);
    expect(clockToMinute('')).toBe(null);
    expect(clockToMinute('25:00')).toBe(null);
    expect(clockToMinute('abends')).toBe(null);
  });
});

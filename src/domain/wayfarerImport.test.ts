import { describe, expect, it } from 'vitest';
import type { CalendarDef } from './calendar';
import { newPage } from './pages';
import { EMPTY_LOG, reviveLog, type LogEntry, type SessionLog } from './sessionLog';
import type { Page } from './types';
import {
  applyImport,
  compareCalendars,
  eveningDoc,
  changedImportedEntries,
  NOT_A_BACKUP,
  NOTES_PARENT_TITLE,
  OLD_BACKUP,
  parseWayfarerBackup,
  planImport,
  planIsEmpty,
  planPagesUndo,
  planSummary,
  textToDoc,
  undoImport,
  w1LineId,
  w1PageId,
  w1SessionId,
  type WayfarerBackup,
} from './wayfarerImport';

const CAL = {
  id: 'c',
  name: 'Testkalender',
  months: [
    { name: 'Erstmond', days: 30 },
    { name: 'Zweitmond', days: 30 },
  ],
  weekdays: ['Eins', 'Zwei'],
  leapRule: 'none',
  weekdayAnchor: { day: 0, weekday: 0 },
  eras: [{ id: 'e', label: 'n. T.', offset: 0 }],
  moons: [],
};

/** Eine erfundene Sicherung aus Wayfarer 1. */
function rawBackup(): Record<string, unknown> {
  return {
    format: 'wayfarer-sicherung',
    version: 1,
    exportedAt: '2026-11-10T14:05:00.000Z',
    campaign: { id: 'campaign', schema: 1, name: 'Testwelt', calendar: CAL },
    state: { id: 'state', now: 5000 },
    entities: [
      { id: 'ortA', kind: 'place', name: 'Ort A', aliases: [] },
      { id: 'personB', kind: 'person', name: 'Person B', aliases: ['Bee'] },
      { id: 'personC', kind: 'person', name: 'Person C', aliases: [] },
      { id: 'ortD', kind: 'place', name: 'Ort D', aliases: [] },
    ],
    sessions: [
      { id: 's1', number: 1, title: 'Anfang', realDate: '2026-01-05', startAt: 100, endAt: 900, notes: 'Erster Absatz\n\n- Punkt eins\n- Punkt zwei', recap: 'Kurz gesagt.' },
      { id: 's2', number: 2, title: '', realDate: '2026-01-12', startAt: 1000, endAt: null, notes: '', recap: '' },
      { id: 'kaputt' },
    ],
    chronicle: [
      { id: 'l2', kind: 'meeting', at: 300, sessionId: 's1', text: 'Die Gruppe trifft Person B am Markt.', refs: ['personB'], created: '2026-01-05T20:10:00.000Z' },
      { id: 'l1', kind: 'note', at: 200, sessionId: 's1', text: 'Regen setzt ein.', refs: [], placeId: 'ortA' },
      { id: 'l3', kind: 'promise', at: 400, sessionId: 's1', text: 'Die Gruppe bringt das Paket.', refs: ['personC'], promise: { due: 2000, done: true, failed: false } },
      { id: 'l4', kind: 'travel', at: 1100, sessionId: 's2', text: '', travel: { fromId: 'ortA', toId: 'ortD', minutes: 120 } },
      { id: 'l5', kind: 'attitude', at: 1200, sessionId: 's2', text: '', attitude: { fromId: 'personB', toId: 'party', before: 0, after: 3 } },
      { id: 'l6', kind: 'rumor', at: 1300, sessionId: 's2', text: 'Im Keller wohnt etwas.', rumor: { sourceId: null, truth: 'false' } },
      { id: 'l7', kind: 'event', at: 1400, sessionId: null, text: 'Markttag' },
      { id: 'l8', kind: 'unbekannt', at: 1500, text: 'Merkwürdige Art', refs: ['nichtDa'] },
      'kein Eintrag',
    ],
  };
}

function parsed(raw: unknown = rawBackup()): WayfarerBackup {
  const r = parseWayfarerBackup(raw);
  if (!r.ok) throw new Error(r.error);
  return r.backup;
}

let n = 0;
const makeId = () => `neu-${++n}`;

function page(id: string, title: string, more: Partial<Page> = {}): Page {
  return { ...newPage({ id, parentId: null, order: 0, now: 1, title }), ...more };
}

const PAGES: Page[] = [page('p-ort-a', 'Ort A'), page('p-person-b', 'person b'), page('p-vorlage', 'Person C', { isTemplate: true })];

describe('parseWayfarerBackup', () => {
  it('erkennt Fremdes', () => {
    expect(parseWayfarerBackup(null)).toEqual({ ok: false, error: NOT_A_BACKUP });
    expect(parseWayfarerBackup({ format: 'anderes' })).toEqual({ ok: false, error: NOT_A_BACKUP });
  });

  it('liest Abende, Zeilen, Namen und Kalender und lässt Kaputtes weg', () => {
    const b = parsed();
    expect(b.sessions.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(b.lines).toHaveLength(8);
    expect(b.names.get('personB')).toEqual({ name: 'Person B', aliases: ['Bee'], kind: 'person' });
    expect(b.calendar?.months.map((m) => m.name)).toEqual(['Erstmond', 'Zweitmond']);
    expect(b.now).toBe(5000);
  });

  it('erkennt eine Sicherung der allerersten Fassung', () => {
    expect(parseWayfarerBackup({ version: 1, notes: [], events: [] })).toEqual({ ok: false, error: OLD_BACKUP });
  });

  it('verträgt ältere Sicherungen ohne Bereiche', () => {
    const b = parsed({ format: 'wayfarer-sicherung', version: 1 });
    expect(b.sessions).toEqual([]);
    expect(b.lines).toEqual([]);
    expect(b.calendar).toBeNull();
  });
});

describe('planImport', () => {
  const ctx = { log: EMPTY_LOG, pages: PAGES, calendar: null };

  it('übernimmt Abende mit ihren Nummern und Zeilen nach Weltzeit', () => {
    const plan = planImport(parsed(), ctx, makeId, 10);
    expect(plan.sessions.map((s) => [s.id, s.number, s.title, s.realDate])).toEqual([
      ['w1-s1', 1, 'Anfang', '2026-01-05'],
      ['w1-s2', 2, '', '2026-01-12'],
    ]);
    expect(plan.entries.map((e) => e.id)).toEqual(['l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7', 'l8'].map(w1LineId));
    expect(plan.entries.every((e) => !e.auto)).toBe(true);
    expect(plan.counts).toMatchObject({ evenings: 2, lines: 8, pages: 1 });
  });

  it('setzt Arten, Stand und Verweise', () => {
    const plan = planImport(parsed(), ctx, makeId, 10);
    const byId = new Map(plan.entries.map((e) => [e.id, e]));
    const meeting = byId.get('w1-l2');
    expect(meeting?.mark).toBe('meeting');
    expect(meeting?.refs).toEqual([{ pageId: 'p-person-b', label: 'Person B' }]);
    expect(meeting?.sessionId).toBe('w1-s1');
    expect(meeting?.at).toBe(Date.parse('2026-01-05T20:10:00.000Z'));

    const note = byId.get('w1-l1');
    expect(note?.mark).toBeNull();
    expect(note?.placeId).toBe('p-ort-a');
    expect(note?.pages).toEqual(['p-ort-a']);

    // Vorlagen zählen nicht als Seite: der Name bleibt als „@Name“ im Text.
    const promise = byId.get('w1-l3');
    expect(promise?.mark).toBe('promise');
    expect(promise?.status).toBe('yes');
    expect(promise?.due).toBe(2000);
    expect(promise?.text).toBe('Die Gruppe bringt das Paket. · @Person C');

    const travel = byId.get('w1-l4');
    expect(travel?.kind).toBe('travel');
    expect(travel?.pageId).toBeNull();
    expect(travel?.text).toContain('Reise nach Ort D (von Ort A)');
    expect(travel?.minutes).toBe(120);
    expect(travel?.refs).toEqual([{ pageId: 'p-ort-a', label: 'Ort A' }]);

    const attitude = byId.get('w1-l5');
    expect(attitude?.mark).toBe('attitude');
    expect(attitude?.text).toBe('Person B gegenüber der Gruppe: Neutral → Befreundet');
    expect(attitude?.refs).toEqual([{ pageId: 'p-person-b', label: 'Person B' }]);

    expect(byId.get('w1-l6')?.status).toBe('no');
    expect(byId.get('w1-l7')?.kind).toBe('event');
    expect(byId.get('w1-l7')?.text).toBe('Ereignis beginnt: Markttag');
    expect(byId.get('w1-l7')?.sessionId).toBeNull();
    expect(byId.get('w1-l8')?.mark).toBeNull();
    expect(byId.get('w1-l8')?.text).toBe('Merkwürdige Art');
  });

  it('nennt Namen ohne Seite', () => {
    const plan = planImport(parsed(), ctx, makeId, 10);
    expect(plan.unmatched).toEqual(['Ort D', 'Person C']);
    expect(plan.unmatchedTotal).toBe(2);
    expect(plan.counts.linked).toBe(4);
  });

  it('findet Seiten auch über Zweitnamen', () => {
    const raw = rawBackup();
    const pages = [...PAGES, page('p-d', 'Anderer Titel', { aliases: ['ort d'] })];
    const plan = planImport(parsed(raw), { ...ctx, pages }, makeId, 10);
    expect(plan.entries.find((e) => e.id === 'w1-l4')?.pageId).toBe('p-d');
  });

  it('legt eine Seite je Abend mit Notizen unter „Mitschrift aus Wayfarer“ an', () => {
    const plan = planImport(parsed(), ctx, makeId, 10);
    expect(plan.pages.map((p) => p.title)).toEqual([NOTES_PARENT_TITLE, 'Abend 1 – Anfang']);
    const [parent, evening] = plan.pages as [Page, Page];
    expect(plan.parentCreated).toBe(parent.id);
    expect(parent.story && evening.story).toBe(true);
    expect(evening.parentId).toBe(parent.id);
    expect(evening.id).toBe(w1PageId('s1'));
  });

  it('nutzt eine vorhandene Seite „Mitschrift aus Wayfarer“', () => {
    const existing = page('p-parent', 'Mitschrift aus Wayfarer', { story: true });
    const plan = planImport(parsed(), { ...ctx, pages: [...PAGES, existing] }, makeId, 10);
    expect(plan.parentCreated).toBeNull();
    expect(plan.pages.map((p) => p.parentId)).toEqual(['p-parent']);
  });

  it('verdoppelt beim zweiten Mal nichts', () => {
    const b = parsed();
    const first = planImport(b, ctx, makeId, 10);
    const log = applyImport(EMPTY_LOG, first);
    const again = planImport(b, { log, pages: [...PAGES, ...first.pages], calendar: null }, makeId, 10);
    expect(planIsEmpty(again)).toBe(true);
    expect(again.counts).toMatchObject({ skippedEvenings: 2, skippedLines: 8, skippedPages: 1 });
  });

  it('erkennt einen Abend mit gleicher Nummer und gleichem Datum als vorhanden', () => {
    const log: SessionLog = { ...EMPTY_LOG, sessions: [{ id: 'eigen', number: 1, title: '', realDate: '2026-01-05', startAt: 0, endAt: 10 }, { id: 'zwei', number: 2, title: '', realDate: '2026-02-02', startAt: 20, endAt: 30 }] };
    const plan = planImport(parsed(), { ...ctx, log }, makeId, 10);
    expect(plan.sessions.map((s) => s.id)).toEqual(['w1-s2']);
    expect(plan.numberClashes).toEqual([2]);
    expect(plan.entries.find((e) => e.id === 'w1-l2')?.sessionId).toBe('eigen');
  });
});

describe('Arten mit eigenen Angaben', () => {
  /** Eine einzelne Zeile aus einer erfundenen Sicherung, wie sie in Weltwerk ankäme. */
  function lineOf(entry: Record<string, unknown>, extra: Record<string, unknown> = {}, pages: Page[] = PAGES): LogEntry {
    const raw: Record<string, unknown> = { ...rawBackup(), ...extra, chronicle: [{ id: 'x', at: 10, refs: [], text: '', ...entry }] };
    raw.entities = [...(raw.entities as unknown[]), { id: 'gefA', kind: 'character', name: 'Gefährte A', aliases: [] }];
    const plan = planImport(parsed(raw), { log: EMPTY_LOG, pages, calendar: null }, makeId, 10);
    return plan.entries[0] as LogEntry;
  }

  it('Handel: Käufer, Laden, Waren und Summe stehen im Text', () => {
    expect(lineOf({ kind: 'trade', trade: { direction: 'buy', lines: [{ text: 'Seil', qty: 2, price: 1 }], total: 2 } }).text).toBe('Die Gruppe kauft: 2× Seil · 2 GM');
    const sold = lineOf(
      { kind: 'trade', text: 'Gut verhandelt', trade: { direction: 'sell', toId: 'gefA', shopId: 'l1', lines: [{ text: 'Salz', qty: 20, price: 0.05, unit: 'je Pfund' }, { text: 'Dolch', qty: 1, price: 0.5 }], total: 0.5 } },
      { shops: [{ id: 'l1', title: '', kind: 'Krämer', keeperId: 'personC' }] },
    );
    expect(sold.text).toBe('Gefährte A verkauft an Krämer · Person C: 20 Pfund Salz, Dolch · 5 SM. Gut verhandelt');
    expect(sold.mark).toBe('trade');
  });

  it('Freie Zeit: Dauer und was jeder tat', () => {
    expect(lineOf({ kind: 'downtime', downtime: { days: 3, activities: [{ characterId: 'gefA', text: 'forscht in der Bibliothek' }] } }).text).toBe(
      'Freie Zeit: 3 Tage\nGefährte A: forscht in der Bibliothek',
    );
    expect(lineOf({ kind: 'downtime', downtime: { days: 0, minutes: 180 } }).text).toBe('Freie Zeit: 3 Std.');
  });

  it('Beziehung: die Art steht als Wort da', () => {
    expect(lineOf({ kind: 'bond', bond: { fromId: 'personC', toId: 'ortD', type: 'knows', label: '' } }).text).toBe('Beziehung: Person C kennt Ort D');
    expect(lineOf({ kind: 'bond', bond: { fromId: 'personC', toId: 'ortD', type: 'custom', label: 'schuldet Geld' } }).text).toBe('Beziehung: Person C schuldet Geld Ort D');
  });

  it('Enthüllung und Hinweis: Name, Geheimnis und Hinweis bleiben erhalten', () => {
    const reveal = lineOf(
      { kind: 'reveal', refs: ['personB'], reveal: { prepSecretId: 'g1', alias: { entityId: 'personB', name: 'Der Graue' } } },
      { preps: [{ id: 'v1', secrets: [{ id: 'g1', text: 'Der Turm ist hohl' }] }] },
    );
    expect(reveal.text).toBe('Aufgedeckt: Der Turm ist hohl · Person B heißt auch „Der Graue“');
    expect(reveal.refs).toEqual([{ pageId: 'p-person-b', label: 'Person B' }]);
    const clue = lineOf({ kind: 'clue', clue: { threadId: 'f1', hintId: 'h1' } }, { threads: [{ id: 'f1', title: 'Wer stahl die Glocke?', hints: [{ id: 'h1', text: 'Spuren im Mehl' }] }] });
    expect(clue.text).toBe('Hinweis gefunden: Spuren im Mehl (Wer stahl die Glocke?)');
  });

  it('Verbleib ohne Ort: ein Gefährte ist wieder bei der Gruppe', () => {
    expect(lineOf({ kind: 'whereabouts', whereabouts: { entityId: 'gefA', placeId: null } }).text).toBe('Gefährte A → wieder bei der Gruppe');
    expect(lineOf({ kind: 'whereabouts', whereabouts: { entityId: 'personC', placeId: null } }).text).toBe('Person C → unbekannt');
  });

  it('ohne Text: die Namen statt „(ohne Text)“, außer Weltwerk baut die Kopfzeile selbst', () => {
    const knowledge = lineOf({ kind: 'knowledge', refs: ['ortD'] });
    expect(knowledge.text).toBe('Ort D');
    const meeting = lineOf({ kind: 'meeting', refs: ['personB'] });
    expect(meeting.text).toBe('');
    expect(meeting.pages).toEqual(['p-person-b']);
    const lore = lineOf({ kind: 'lore', refs: ['personB'] });
    expect(lore.text).toBe('Person B');
    expect(lore.refs).toEqual([{ pageId: 'p-person-b', label: 'Person B' }]);
  });
});

describe('anwenden und zurücknehmen', () => {
  it('sortiert neue Zeilen nach Weltzeit ein und lässt Vorhandenes unverändert', () => {
    const own: LogEntry = { id: 'mine', kind: 'note', text: 'Eigene Zeile', time: 1150, at: 0, pageId: null, minutes: null, clockId: null, eventId: null, auto: false, edited: false, undone: false, mark: null, status: null, refs: [], pages: [], sessionId: null, placeId: null, due: null };
    const log: SessionLog = { ...EMPTY_LOG, entries: [own] };
    const plan = planImport(parsed(), { log, pages: PAGES, calendar: null }, makeId, 10);
    const next = applyImport(log, plan);
    expect(next.entries.map((e) => e.id)).toEqual(['w1-l1', 'w1-l2', 'w1-l3', 'w1-l4', 'mine', 'w1-l5', 'w1-l6', 'w1-l7', 'w1-l8']);
    expect(next.entries.find((e) => e.id === 'mine')).toBe(own);
    const back = undoImport(next, plan);
    expect(back.entries).toEqual([own]);
    expect(back.sessions).toEqual([]);
  });

  it('lässt beim Zurücknehmen Zeilen stehen, die seither in einem übernommenen Abend dazukamen', () => {
    const plan = planImport(parsed(), { log: EMPTY_LOG, pages: PAGES, calendar: null }, makeId, 10);
    const next = applyImport(EMPTY_LOG, plan);
    const later: LogEntry = { ...(next.entries[0] as LogEntry), id: 'spaeter', sessionId: w1SessionId('s2') };
    const back = undoImport({ ...next, entries: [...next.entries, later] }, plan);
    expect(back.entries).toEqual([{ ...later, sessionId: null }]);
  });

  it('lässt übernommene Zeilen stehen, die seither geändert wurden – auch nach Speichern und Laden', () => {
    const plan = planImport(parsed(), { log: EMPTY_LOG, pages: PAGES, calendar: null }, makeId, 10);
    const loaded = reviveLog(JSON.parse(JSON.stringify(applyImport(EMPTY_LOG, plan))));
    expect(changedImportedEntries(loaded, plan)).toEqual([]);
    const edited = loaded.entries.map((e) => (e.id === 'w1-l3' ? { ...e, status: 'no' as const } : e.id === 'w1-l1' ? { ...e, text: 'Starker Regen.', edited: true } : e));
    const log = { ...loaded, entries: edited };
    expect(changedImportedEntries(log, plan).sort()).toEqual(['w1-l1', 'w1-l3']);
    const back = undoImport(log, plan);
    expect(back.entries.map((e) => [e.id, e.sessionId])).toEqual([
      ['w1-l1', null],
      ['w1-l3', null],
    ]);
    expect(back.entries.find((e) => e.id === 'w1-l1')?.text).toBe('Starker Regen.');
  });
});

describe('Seiten zurücknehmen', () => {
  const plan = planImport(parsed(), { log: EMPTY_LOG, pages: PAGES, calendar: null }, makeId, 10);
  const [parent, evening] = plan.pages as [Page, Page];

  it('entfernt Unberührtes ganz', () => {
    expect(planPagesUndo(plan.pages, [...PAGES, ...plan.pages])).toEqual({ remove: [evening.id, parent.id], trashRoots: [], keep: [] });
  });

  it('behält die Elternseite, solange darunter eine eigene Seite hängt', () => {
    const own = page('eigen', 'Eigene Unterseite', { parentId: evening.id, story: true });
    expect(planPagesUndo(plan.pages, [...PAGES, ...plan.pages, own])).toEqual({ remove: [], trashRoots: [], keep: [evening.id, parent.id] });
  });

  it('legt Geändertes samt Elternseite als einen Zweig in den Papierkorb', () => {
    const changed = { ...evening, updatedAt: evening.updatedAt + 1 };
    expect(planPagesUndo(plan.pages, [...PAGES, parent, changed])).toEqual({ remove: [], trashRoots: [parent.id], keep: [] });
  });
});

describe('Seiten der Abende', () => {
  const ctx = { log: EMPTY_LOG, pages: PAGES, calendar: null };

  it('zählen als gespielt', () => {
    const plan = planImport(parsed(), ctx, makeId, 10);
    expect(plan.pages[1]?.playState).toBe('played');
  });

  it('meldet Seiten im Papierkorb, statt sie doppelt anzulegen', () => {
    const first = planImport(parsed(), ctx, makeId, 10);
    const binned = first.pages.map((p) => ({ ...p, deletedAt: 5 }));
    const again = planImport(parsed(), { ...ctx, pages: [...PAGES, ...binned] }, makeId, 10);
    expect(again.pages).toEqual([]);
    expect(again.counts).toMatchObject({ skippedPages: 1, trashedPages: 1 });
  });

  it('findet die verschobene Seite „Mitschrift aus Wayfarer“ über ihre Abende', () => {
    const raw = rawBackup();
    (raw.sessions as Record<string, unknown>[])[1] = { id: 's2', number: 2, title: '', realDate: '2026-01-12', startAt: 1000, endAt: null, notes: 'Neu', recap: '' };
    const top = page('p-kampagne', 'Kampagne', { story: true });
    const moved = page('p-mitschrift', NOTES_PARENT_TITLE, { story: true, parentId: 'p-kampagne' });
    const old = page(w1PageId('s1'), 'Abend 1 – Anfang', { story: true, parentId: 'p-mitschrift' });
    const plan = planImport(parsed(raw), { ...ctx, pages: [...PAGES, top, moved, old] }, makeId, 10);
    expect(plan.parentCreated).toBeNull();
    expect(plan.pages.map((p) => [p.id, p.parentId])).toEqual([[w1PageId('s2'), 'p-mitschrift']]);
  });
});

describe('Speichern', () => {
  it('übersteht Speichern und Laden unverändert', () => {
    const plan = planImport(parsed(), { log: EMPTY_LOG, pages: PAGES, calendar: null }, makeId, 10);
    const log = applyImport(EMPTY_LOG, plan);
    expect(reviveLog(JSON.parse(JSON.stringify(log)))).toEqual(log);
  });
});

describe('Kalender', () => {
  const w1 = parsed().calendar as CalendarDef;
  it('vergleicht Monate', () => {
    expect(compareCalendars(w1, null)).toBe('none-in-weltwerk');
    expect(compareCalendars(null, w1)).toBe('none-in-backup');
    expect(compareCalendars(w1, { ...w1, months: w1.months.map((m) => ({ ...m })) })).toBe('same');
    expect(compareCalendars(w1, { ...w1, months: [{ name: 'Erstmond', days: 31, leapDays: 0 }, { name: 'Zweitmond', days: 30, leapDays: 0 }] })).toBe('different');
  });

  it('achtet auf Zeitrechnung und Wochentage', () => {
    expect(compareCalendars(w1, { ...w1, eras: [{ id: 'e', label: 'n. T.', offset: -700 }] })).toBe('different');
    expect(compareCalendars(w1, { ...w1, weekdays: ['Eins', 'Drei'] })).toBe('different');
    expect(compareCalendars(w1, { ...w1, weekdayAnchor: { day: 0, weekday: 1 } })).toBe('different');
    // Derselbe Wochentag, nur an einem anderen Tag festgemacht.
    expect(compareCalendars(w1, { ...w1, weekdayAnchor: { day: 2, weekday: 0 } })).toBe('same');
  });
});

describe('Text der Abende', () => {
  it('macht Absätze, Listen und Überschriften', () => {
    expect(textToDoc('Eins\n\n- a\n- b\n# Kopf\nZwei')).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: 'Eins' }] },
      { type: 'bulletList', content: [
        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }] },
        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'b' }] }] },
      ] },
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Kopf' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Zwei' }] },
    ]);
  });

  it('macht tiefe Überschriften höchstens zur Ebene 3, die der Editor kennt', () => {
    expect(textToDoc('### Kampf\n###### Ganz tief').map((n) => n.attrs?.level)).toEqual([3, 3]);
  });

  it('nimmt Rückblick und Notizen aus der Datei mit, leere Abende bekommen keine Seite', () => {
    expect(eveningDoc({ notes: '', recap: ' ', sourceText: '', sourceFile: '' })).toBeNull();
    const doc = eveningDoc({ notes: 'N', recap: 'R', sourceText: 'Q', sourceFile: 'abend.md' });
    expect(doc?.content?.map((c) => c.type)).toEqual(['paragraph', 'heading', 'paragraph', 'heading', 'paragraph']);
  });

  it('fasst zusammen', () => {
    expect(planSummary({ evenings: 12, lines: 340, pages: 9 })).toBe('12 Abende, 340 Zeilen, 9 Seiten für die Notizen der Abende');
    expect(planSummary({ evenings: 1, lines: 0, pages: 0 })).toBe('1 Abend');
  });
});

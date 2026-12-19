import { describe, expect, it } from 'vitest';
import { newCalendar } from './calendar';
import { newPage } from './pages';
import { EMPTY_STORY } from './questions';
import { addNote, EMPTY_LOG } from './sessionLog';
import { srdPageHash } from './srdImport';
import { buildTextExport, defaultExportOptions, exportCounts, exportPageCount, type TextExportInput } from './textExport';
import type { DocNode, Page } from './types';

// Erfundene Welt.
const t = (text: string, ...marks: string[]): DocNode => ({ type: 'text', text, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const para = (...content: DocNode[]): DocNode => ({ type: 'paragraph', content });
const doc = (...content: DocNode[]): DocNode => ({ type: 'doc', content });
const ww = (data: unknown): DocNode => ({ type: 'wwBlock', attrs: { data } });
const page = (id: string, title: string, over: Partial<Page> = {}): Page => ({ ...newPage({ id, parentId: null, order: 0, now: 1, title }), ...over });

const input = (pages: Page[], over: Partial<TextExportInput> = {}): TextExportInput => ({
  name: 'Nebelreich',
  pages,
  world: { calendar: null, now: 0, previousNow: null, placeId: null },
  log: EMPTY_LOG,
  events: [],
  story: EMPTY_STORY,
  ...over,
});
const run = (pages: Page[], over: Partial<TextExportInput> = {}, opts: Partial<ReturnType<typeof defaultExportOptions>> = {}) =>
  buildTextExport(input(pages, over), { ...defaultExportOptions(), ...opts }, '9. Dezember 2026');

describe('Als Text exportieren', () => {
  it('schreibt Seiten in der Reihenfolge des Baums, mit Pfad, Zweitnamen und aktuellem Verweistitel', () => {
    const out = run([
      page('b', 'Turm', { parentId: 'a', aliases: ['Der Finger'], content: doc(para(t('Gehört zu '), { type: 'pageLink', attrs: { id: 'a', label: 'Alter Name' } }, t('.'))) }),
      page('a', 'Moorhafen', { content: doc({ type: 'heading', attrs: { level: 1 }, content: [t('Lage')] }, para(t('Am '), t('Rand', 'bold'), t(' des Moors'))) }),
    ]);
    expect(out.indexOf('## Moorhafen')).toBeLessThan(out.indexOf('## Turm'));
    expect(out).toContain('#### Lage\n\nAm **Rand** des Moors');
    expect(out).toContain('- Liegt unter: Moorhafen\n- Auch genannt: Der Finger');
    expect(out).toContain('Gehört zu [[Moorhafen]].');
  });

  it('Listen, Aufgaben, Tabellen und Aufklapper bleiben lesbar', () => {
    const li = (...c: DocNode[]): DocNode => ({ type: 'listItem', content: c });
    const cell = (text: string): DocNode => ({ type: 'tableCell', content: [para(t(text))] });
    const out = run([
      page('a', 'Liste', {
        content: doc(
          { type: 'bulletList', content: [li(para(t('eins')), { type: 'orderedList', attrs: { start: 3 }, content: [li(para(t('drei')))] })] },
          { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [para(t('fertig'))] }] },
          { type: 'table', content: [{ type: 'tableRow', content: [cell('A|B'), cell('C')] }, { type: 'tableRow', content: [cell('1'), cell('2')] }] },
          { type: 'details', content: [{ type: 'detailsSummary', content: [t('Mehr')] }, { type: 'detailsContent', content: [para(t('drin'))] }] },
        ),
      }),
    ]);
    expect(out).toContain('- eins\n  3. drei');
    expect(out).toContain('- [x] fertig');
    expect(out).toContain('| A\\|B | C |\n| --- | --- |\n| 1 | 2 |');
    expect(out).toContain('**▸ Mehr**\n\ndrin');
  });

  it('kennzeichnet Geheimnisse und lässt sie auf Wunsch weg, auch in Reitern', () => {
    const secret: DocNode = { type: 'secret', content: [para(t('Der Wirt lügt'))] };
    const pages = [page('a', 'Schenke', { content: doc(secret), tabs: [{ id: 't', name: 'Hinten', content: doc(para(t('Keller')), secret) }] })];
    expect(run(pages)).toContain('> **Geheimnis:**\n> Der Wirt lügt');
    const without = run(pages, {}, { secrets: false });
    expect(without).not.toContain('Der Wirt lügt');
    expect(without).toContain('### Reiter: Hinten\n\nKeller');
  });

  it('Werte mit Rechnung, Stufen, Regelbaustein; Unbekanntes steht als Daten da', () => {
    const out = run([
      page('a', 'Moorläufer', {
        content: doc(
          ww({
            kind: 'stats',
            id: 's',
            stats: { title: '', def: null, fields: [{ id: 'k', name: 'Kraft', type: 'number' }, { id: 'm', name: 'Mod', type: 'formula', expr: 'abrunden((Kraft - 10) / 2)', sign: true }, { id: 'tp', name: 'TP', type: 'pool' }], values: { k: 14, tp: { cur: 3, max: 9 } } },
          }),
          ww({ kind: 'levels', id: 'l', levels: { title: 'Rang', first: 1, last: 3, columns: [{ id: 'c', name: 'Gabe', type: 'refs' }], rows: [{ level: 2, cells: { c: [{ id: 'g', label: 'alt', note: 'einmalig' }] } }] } }),
          ww({ kind: 'rule', id: 'r', rule: { variant: 'feature', levels: [2], choices: [], effects: [{ t: 'prof', what: 'skill', ids: ['athletics'] }] } }),
          ww({ kind: 'spaeter', id: 'x', wert: 7 }),
        ),
      }),
      page('g', 'Nebelschritt'),
    ]);
    expect(out).toContain('**Werte:**\n- Kraft: 14\n- Mod: +2\n- TP: 3 / 9');
    expect(out).toContain('| 2 | [[Nebelschritt]] (einmalig) |');
    expect(out).toMatch(/\*\*Regelbaustein:\*\* .*Stufe 2/);
    expect(out).toMatch(/- Wirkung: .*Athletik/);
    expect(out).toContain('{"kind":"spaeter","id":"x","wert":7}');
  });

  it('Spielerfigur: Angaben mit Seitentiteln, aber weder Name noch Kennung des Spielers', () => {
    const s = { at: 1, n: 1, by: 'geraet' };
    const out = run([
      page('k', 'Laternenwache'),
      page('pc', 'Ilva', {
        area: 'party',
        content: doc(ww({ kind: 'character', id: 'c', owner: 'Spielername', char: { id: 'c1', owner: 'kennung-77', rev: 1, e: { 'lvl/1': { v: { cls: 'k', hp: 8 }, s } } }, history: [] })),
      }),
    ]);
    expect(out).toContain('- lvl/1: cls [[Laternenwache]], hp 8');
    expect(out).not.toContain('Spielername');
    expect(out).not.toContain('kennung-77');
  });

  it('lässt Papierkorb, abgewählte Bereiche und unveränderte SRD-Seiten weg und sagt es oben', () => {
    const srd = page('s', 'Regelseite', { area: 'rules' });
    const untouched: Page = { ...srd, origin: { source: 'srd-5.2.1', id: 'x', hash: srdPageHash(srd) } };
    const changed: Page = { ...untouched, id: 's2', title: 'Eigene Regel' };
    const pages = [page('a', 'Welt'), page('w', 'Weg', { deletedAt: 5, deletedRoot: true }), page('b', 'Wesen', { area: 'bestiary' }), untouched, changed];
    const counts = exportCounts(pages);
    expect(counts).toEqual([
      { section: 'world', own: 1, srd: 0 },
      { section: 'bestiary', own: 1, srd: 0 },
      { section: 'rules', own: 1, srd: 1 },
    ]);
    const sections = new Set(['world', 'rules'] as const);
    expect(exportPageCount(counts, { sections, untouchedSrd: false })).toBe(2);
    expect(exportPageCount(counts, { sections, untouchedSrd: true })).toBe(3);
    const out = run(pages, {}, { sections });
    expect(out).toContain('2 Seiten.');
    expect(out).toContain('1 unveränderte Seiten aus dem SRD');
    expect(out).toContain('Nicht dabei: Bestiarium.');
    for (const gone of ['## Weg', '## Wesen', '## Regelseite']) expect(out).not.toContain(gone);
    expect(out).toContain('## Eigene Regel');
  });

  it('Seiten in einem Kreis aus Eltern gehen nicht verloren', () => {
    const out = run([page('a', 'Eins', { parentId: 'b' }), page('b', 'Zwei', { parentId: 'a' })]);
    expect(out).toContain('## Eins');
    expect(out).toContain('## Zwei');
  });

  it('Chronik: Mitschrift nach Session, Ereignisse, Fragen und Ideen – abwählbar', () => {
    const log = addNote({ ...EMPTY_LOG, sessions: [{ id: 's1', number: 1, title: 'Ankunft', realDate: '2026-12-01', startAt: 0, endAt: null }], runningId: 's1' }, { id: 'e', time: 60, at: 1 }, 'Boot gemietet');
    const over: Partial<TextExportInput> = {
      world: { calendar: newCalendar(), now: 0, previousNow: null, placeId: 'a' },
      log,
      events: [{ id: 'f', title: 'Lichterfest', day: 3, minute: null, days: 1, repeat: 'none', until: null, placeId: 'a', pageId: null, note: '' }],
      story: { ...EMPTY_STORY, questions: [{ id: 'q', text: 'Wer rief?', answer: 'open', note: '', createdAt: 1, updatedAt: 1 }], ideas: [{ id: 'i', text: 'Glocke im Moor', createdAt: 1, updatedAt: 1 }] },
    };
    const out = run([page('a', 'Moorhafen')], over);
    expect(out).toMatch(/## Session 1: Ankunft \(2026-12-01\)\n\n- .*01:00: .*Boot gemietet/);
    expect(out).toMatch(/Lichterfest \(Ort \[\[Moorhafen\]\]\)/);
    expect(out).toContain('- Wer rief? – Offen');
    expect(out).toContain('- Glocke im Moor');
    expect(out).toContain('Die Gruppe ist hier: [[Moorhafen]]');
    expect(run([page('a', 'Moorhafen')], over, { chronicle: false })).not.toContain('Boot gemietet');
  });
});

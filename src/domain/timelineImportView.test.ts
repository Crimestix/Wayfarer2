import { describe, expect, it } from 'vitest';
import { CAL, rawTimeline, timelinePages } from './__fixtures__/timelineWorld';
import { planTimelineImport, readTimelineFile, type ImportDecisions, type TimelineFile } from './timelineImport';
import { applyLabel, doneText, groupCheck, importSections, importTargets, nothingToDo, openText, withSkipped } from './timelineImportView';
import { packRows } from './timelineTab';
import { buildTree } from './tree';

const file = (): TimelineFile => {
  const r = readTimelineFile(JSON.stringify(rawTimeline()));
  if (!r.ok) throw new Error('unlesbar');
  return r.file;
};
let n = 0;
const plan = (decisions: ImportDecisions = {}, pages = timelinePages()) =>
  planTimelineImport(file(), { pages, calendar: CAL, open: { pageId: 'home', tabId: 'tab' } }, decisions, { now: 10, makeId: () => `neu-${n++}` });

describe('Vorschau des Zeitleisten-Imports', () => {
  it('stellt Fragen nach vorn und ordnet jede Gruppe nach der Zeit', () => {
    const s = importSections(plan().rows, {});
    expect(s[0]?.key).toBe('ask');
    expect(s[0]?.rows.map((r) => r.entry.id)).toEqual(['monolith']);
    expect(s.reduce((sum, x) => sum + x.rows.length, 0)).toBe(66);
    const years = s.find((x) => x.key === 'new')?.rows.map((r) => r.entry.start.year) ?? [];
    expect(years).toEqual([...years].sort((a, b) => a - b));
  });

  it('lässt eine beantwortete Frage an ihrer Stelle, damit man sie ändern kann', () => {
    const first = plan().rows.find((r) => r.entry.id === 'monolith');
    const p = plan({ pages: { monolith: { kind: 'page', id: 'mono1' } } });
    const asked = { monolith: { options: first?.options ?? [], offers: first?.offers ?? [], problem: first?.problem ?? null } };
    expect(importSections(p.rows, asked)[0]?.rows[0]?.entry.id).toBe('monolith');
    expect(importSections(p.rows, {})[0]?.key).not.toBe('ask');
  });

  it('sucht in Titel, Ort und Datum', () => {
    const found = importSections(plan().rows, {}, 'nordfeld').flatMap((s) => s.rows.map((r) => r.entry.id));
    expect(found.sort()).toEqual(['krieg', 'schlacht']);
  });

  it('schaltet Gruppen um und sagt, was der Knopf tut', () => {
    const p = plan();
    const ids = p.rows.map((r) => r.entry.id);
    expect(groupCheck(p.rows, undefined)).toBe('all');
    const one = withSkipped({}, [ids[0] as string], false);
    expect(groupCheck(p.rows, one.skip)).toBe('some');
    const none = withSkipped({}, ids, false);
    expect(groupCheck(p.rows, none.skip)).toBe('none');
    expect(withSkipped(none, ids, true).skip?.size).toBe(0);
    expect(applyLabel(p.work)).toBe('65 Karten übernehmen');
    expect(openText(p)).toBe('1 Eintrag ist noch offen und kommt nicht mit.');
    expect(doneText(p)).toBe('65 Karten übernommen, 62 Seiten angelegt.');
    const off = plan(none);
    expect(openText(off)).toBe('Nichts ausgewählt.');
    expect(nothingToDo(off)).toBe(false);
  });

  it('bietet jede Zeitleiste und eine neue Seite als Ziel an', () => {
    const pages = timelinePages();
    expect(importTargets(pages, buildTree(pages), 'Chronik').map((t) => t.label)).toEqual(['Weltchronik › Zeitleiste', 'Neue Seite „Chronik“']);
  });
});

it('zeichnet im selben Jahr nach der Reihenfolge, nicht nach Monat und Tag', () => {
  const rows = packRows([{ id: 'zweites', a: 10, b: 100, rank: 1 }, { id: 'erstes', a: 10.7, b: 100, rank: 0 }, { id: 'später', a: 200, b: 300, rank: 2 }]);
  expect([...rows]).toEqual([['erstes', 0], ['zweites', 1], ['später', 0]]);
});

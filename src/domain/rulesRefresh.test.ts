// „Regeln auffrischen“: Nachtragen (SRD) und Nachbessern (Eingefügtes) in einem Schritt. Eingefügtes ist erfunden.
import { describe, expect, it } from 'vitest';
import { newPage } from './pages';
import { emptyRule, type RuleBlock } from './ruleBlocks';
import { needsSrdData, planRulesRefresh, refreshKey, refreshText, rulesRefreshSteps, undoRulesRefresh, type SrdData } from './rulesRefresh';
import { SRD_CATEGORIES, SRD_SOURCE, srdFieldId, type SrdStructure } from './srdFormat';
import { planSrdImport, type SrdSnapshot } from './srdImport';
import type { DocNode, Page } from './types';

const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { import: 'default', eager: true });
const byName = (n: string): unknown => Object.entries(files).find(([p]) => p.endsWith(`/${n}.json`))?.[1];
const srd: SrdData = { snapshot: Object.fromEntries(SRD_CATEGORIES.map((c) => [c, byName(c)])) as SrdSnapshot, structure: byName('structure') as SrdStructure };

const para = (t: string): DocNode => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const block = (data: unknown): DocNode => ({ type: 'wwBlock', attrs: { data } });
/** Eingefügter Hintergrund, dessen Startausrüstung nur im Text steht. */
const pasted: Page = {
  ...newPage({ id: 'bg', parentId: null, order: 0, now: 1, title: 'Flussfischer', area: 'rules' }),
  content: {
    type: 'doc',
    content: [
      block({ kind: 'rule', id: 'bg-rule', rule: { ...emptyRule('background'), abilities: ['str', 'wis', 'cha'] } as RuleBlock }),
      block({ kind: 'stats', id: 'bg-stats', stats: { title: '', def: null, fields: [{ id: srdFieldId('starting-equipment'), name: 'Ausrüstung', type: 'text' }], values: { [srdFieldId('starting-equipment')]: 'Choose A or B: (A) Rope, 2 Pouches, 12 GP; or (B) 50 GP' } } }),
      para('Wer am Fluss lebt.'),
    ],
  },
};
/** Früher übernommene SRD-Seite, der der Regelbaustein noch fehlt. */
const full = planSrdImport(srd.snapshot, srd.structure!, [], [], 1, {}).pages;
const alert = full.find((p) => p.title === 'Wachsam')!;
const old: Page = { ...alert, origin: { source: SRD_SOURCE, id: alert.origin!.id, hash: alert.origin!.hash }, content: { ...alert.content, content: (alert.content.content ?? []).filter((n) => (n.attrs?.['data'] as { kind?: string } | undefined)?.kind !== 'rule') } };
const pages = [old, pasted];
const texts = (p: Page): string => JSON.stringify((p.content.content ?? []).filter((n) => n.type !== 'wwBlock'));

describe('planRulesRefresh', () => {
  const items = planRulesRefresh(pages, srd, 9);
  const after = pages.map((p) => items.find((i) => i.pageId === p.id)?.page ?? p);

  it('trägt SRD-Bausteine nach und liest Eingefügtes neu – in einem Schritt, Text unverändert', () => {
    expect(items.map((i) => [i.pageId, i.changes])).toEqual([[old.id, true], ['bg', true]]);
    expect(items[0]!.backfill?.added).toHaveLength(1);
    expect(items[1]!.repair).not.toBeNull();
    after.forEach((p, i) => expect(texts(p)).toBe(texts(pages[i]!)));
  });

  it('ein zweiter Lauf hat nichts mehr zu tun', () => {
    expect(planRulesRefresh(after, srd, 10).filter((i) => i.changes)).toEqual([]);
  });

  it('Abgewähltes bleibt; ohne Datenstand wird nur Eingefügtes geprüft', () => {
    expect(planRulesRefresh(pages, srd, 9, { skipped: new Set([old.id]) }).map((i) => i.pageId)).toEqual(['bg']);
    expect(planRulesRefresh(pages, null, 9).map((i) => i.pageId)).toEqual(['bg']);
    expect(needsSrdData(pages)).toBe(true);
    expect(needsSrdData([pasted, { ...old, deletedAt: 3 }])).toBe(false);
  });

  it('in Häppchen kommt dasselbe heraus', () => {
    const run = rulesRefreshSteps(pages, srd, 9);
    let steps = 0;
    let r = run.next();
    while (!r.done) {
      steps++;
      r = run.next();
    }
    expect(steps).toBeGreaterThan(5);
    expect(r.value).toEqual(items);
  });

  it('Zurücknehmen stellt den alten Stand her, später Geändertes bleibt', () => {
    const applied = items.map((i) => i.page);
    const all = undoRulesRefresh(pages, applied, (id) => applied.find((p) => p.id === id), 11);
    expect(all.kept).toBe(0);
    expect(all.pages.map((p) => ({ ...p, updatedAt: 0 }))).toEqual(pages.map((p) => ({ ...p, updatedAt: 0 })));
    expect(all.pages[0]!.origin).toEqual({ ...old.origin, source: SRD_SOURCE });
    const edited = { ...applied[1]!, content: { type: 'doc', content: [para('Neu geschrieben.')] } };
    const part = undoRulesRefresh(pages, applied, (id) => (id === 'bg' ? edited : applied[0]), 11);
    expect([part.kept, part.pages.map((p) => p.id)]).toEqual([1, [old.id]]);
  });

  it('die Kennung hängt nur am Vorschlag, nicht am Zeitpunkt', () => {
    expect(refreshKey(planRulesRefresh(pages, srd, 77))).toBe(refreshKey(items));
    expect(refreshKey(planRulesRefresh([pasted], srd, 9))).not.toBe(refreshKey(items));
  });

  it('Wortlaut', () => {
    expect(refreshText(1)).toBe('Eine Regelseite kann besser rechnen');
    expect(refreshText(163)).toBe('163 Regelseiten können besser rechnen');
  });
});

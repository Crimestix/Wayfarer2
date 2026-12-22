import { describe, expect, it } from 'vitest';
import { RULES_WORLD } from './__fixtures__/rulesWorld';
import { newPage } from './pages';
import { emptyRule, type RuleBlock } from './ruleBlocks';
import { HINT_HIDDEN, HINT_NO_SOURCE, HINT_SECRET, type RuleContext } from './ruleForm';
import { AUTO_RELEASE_MS, autoReleaseIn, bookStatsLabel, bytesText, makeRelease, releaseLine, releaseState, reviveRelease, reviveSavedRules, ruleAppView, scopeText, TEXT_ONLY } from './rulesRelease';
import { srdFieldId } from './srdFormat';
import type { Stats } from './stats';
import type { Page } from './types';

const h = (c: string) => c.repeat(64);

describe('Freigabe des Regelwerks', () => {
  const release = makeRelease({ hash: h('a'), bytes: 30_000 }, [{ hash: h('b'), bytes: 200_000 }, { hash: h('c'), bytes: 270_000 }], 1000, 1361);

  it('Verzeichnis zuerst, Bytes zusammen', () => {
    expect(release).toEqual({ index: h('a'), at: 1000, pages: 1361, bytes: 500_000, blobs: [h('a'), h('b'), h('c')] });
    expect(reviveRelease(release)).toEqual(release);
    expect(reviveRelease({ ...release, blobs: ['kurz'] })).toBeNull();
    expect(reviveSavedRules({ fingerprint: 'f1', release })).toEqual({ fingerprint: 'f1', release });
    expect(reviveSavedRules({ fingerprint: '', release })).toBeNull();
    expect(reviveSavedRules(null)).toBeNull();
  });

  it('Stand: nie, freigegeben, geändert, verloren, fremd', () => {
    const saved = { fingerprint: 'f1', release };
    expect(releaseState(null, null, 'f1')).toBe('none');
    expect(releaseState(null, undefined, 'f1')).toBe('none');
    expect(releaseState(saved, release, 'f1')).toBe('released');
    expect(releaseState(saved, undefined, 'f1')).toBe('released');
    expect(releaseState(saved, release, null)).toBe('released');
    expect(releaseState(saved, release, 'f2')).toBe('changed');
    expect(releaseState(saved, null, 'f1')).toBe('lost');
    expect(releaseState(saved, { ...release, index: h('d') }, 'f1')).toBe('other');
    expect(releaseState(null, release, 'f1')).toBe('other');
  });

  it('Zeilen auf Deutsch', () => {
    expect(bytesText(500_000)).toBe('0,5 MB');
    expect(bytesText(84_200)).toBe('84 KB');
    expect(releaseLine(release)).toMatch(/^Freigegeben am .* · 1\.361 Seiten · 0,5 MB$/);
    expect(scopeText(RULES_WORLD)).toMatch(/^\d+ Seiten · 1 Klasse · 1 Unterklasse · 1 Spezies · 1 Hintergrund · 2 Talente · \d+ Fähigkeiten$/);
  });
});

describe('Von selbst an die Spieler geben', () => {
  it('nur eingeschaltet und geändert, eine Minute nach der letzten Änderung', () => {
    expect(autoReleaseIn(false, 'changed', 0, 1e6)).toBeNull();
    for (const s of ['none', 'released', 'lost', 'other'] as const) expect(autoReleaseIn(true, s, 0, 1e6)).toBeNull();
    expect(autoReleaseIn(true, 'changed', 1e6, 1e6 + 10_000)).toBe(AUTO_RELEASE_MS - 10_000);
    expect(autoReleaseIn(true, 'changed', 0, 1e6)).toBe(0);
  });
});

describe('ruleAppView', () => {
  const ctx = (extra: Partial<RuleContext> = {}): RuleContext => ({ pageRules: [], hasSource: true, underClass: true, playerVisible: true, ...extra });
  const feature = (extra: Partial<RuleBlock> = {}): RuleBlock => ({ ...emptyRule('feature'), levels: [3], ...extra }) as RuleBlock;
  const hp: RuleBlock = feature({ effects: [{ t: 'hpPerLevel', amount: 2 }] });

  it('sagt in einer Zeile, was rechnet – oder dass nichts rechnet', () => {
    const one = ruleAppView(hp, ctx());
    expect([one.head, one.counts, one.list]).toEqual(['Stufe 3', true, []]);
    expect(one.line).toMatch(/^In der App: .+/);
    expect(ruleAppView(feature(), ctx())).toEqual({ head: 'Stufe 3', line: TEXT_ONLY, list: [], counts: false });
    expect(ruleAppView(feature({ effects: [{ t: 'note', text: 'Leise.' }] }), ctx()).counts).toBe(false);
    const two = ruleAppView(feature({ effects: [...hp.effects, { t: 'note', text: 'Leise.' }] }), ctx());
    expect(two.line).toBe('In der App: 2 Wirkungen');
    expect(two.list).toHaveLength(2);
  });

  it('Kopf-Bausteine: Klasse und Spezies rechnen immer, eine Unterklasse über ihre Merkmale', () => {
    expect(ruleAppView(emptyRule('class'), ctx()).line).toContain('Trefferpunkte, Rettungswürfe und Übungen');
    expect(ruleAppView(emptyRule('species'), ctx()).counts).toBe(true);
    expect(ruleAppView(emptyRule('subclass'), ctx())).toMatchObject({ counts: false, line: 'In der App: wählbar – gerechnet wird in ihren Merkmalen' });
    expect(ruleAppView(emptyRule('feat'), ctx()).line).toBe(TEXT_ONLY);
    expect(ruleAppView({ ...emptyRule('background'), abilities: ['str', 'dex', 'con'] } as RuleBlock, ctx()).line).toBe('In der App: Attributswerte');
  });

  it('nennt immer, warum ein Baustein nicht zählt', () => {
    expect(ruleAppView(hp, ctx({ playerVisible: false }))).toMatchObject({ line: HINT_HIDDEN, counts: false });
    expect(ruleAppView(hp, ctx({ playerVisible: false, inSecret: true })).line).toBe(HINT_SECRET);
    expect(ruleAppView(hp, ctx({ hasSource: false })).line).toBe(HINT_NO_SOURCE);
    expect(ruleAppView(hp, ctx({ playerVisible: false }), { template: true }).line).toMatch(/^Vorlage/);
  });
});

describe('bookStatsLabel', () => {
  const stats = (...keys: string[]): Stats => ({ title: '', def: null, fields: keys.map((k) => ({ id: k.startsWith('eigen') ? k : srdFieldId(k), name: k, type: 'text' })), values: {} }) as Stats;
  const page = (rule: RuleBlock | null): Page => ({
    ...newPage({ id: 'k', parentId: null, order: 0, now: 1, title: 'Runenwächter', area: 'rules' }),
    content: { type: 'doc', content: rule ? [{ type: 'wwBlock', attrs: { data: { kind: 'rule', id: 'k-rule', rule } } }] : [] },
  });

  it('klappt nur zu, was der Kopf-Baustein ohnehin trägt', () => {
    expect(bookStatsLabel(page(emptyRule('class')), stats('hit-die', 'saves'))).toBe('Angaben aus dem Buch (rechnen nicht)');
    expect(bookStatsLabel(page(emptyRule('feat')), stats('feat-category', 'prerequisite'))).not.toBeNull();
    expect(bookStatsLabel(page(emptyRule('class')), stats('hit-die', 'eigen1'))).toBeNull();
    expect(bookStatsLabel(page(emptyRule('class')), stats('eigen1'))).toBeNull();
    expect(bookStatsLabel(page(emptyRule('item')), stats('item-category', 'weight'))).toBeNull();
    expect(bookStatsLabel(page(emptyRule('feature')), stats('hit-die'))).toBeNull();
    expect(bookStatsLabel(page(null), stats('hit-die'))).toBeNull();
    expect(bookStatsLabel(page(emptyRule('class')), { ...stats('hit-die'), define: true })).toBeNull();
    expect(bookStatsLabel(page(emptyRule('class')), stats())).toBeNull();
  });

  it('sagt dazu, wenn das Regelpaket die Ausrüstung noch von dort liest', () => {
    const s = { ...stats('starting-equipment'), values: { [srdFieldId('starting-equipment')]: 'Seil, 5 GM' } };
    expect(bookStatsLabel(page(emptyRule('background')), s)).toBe('Angaben aus dem Buch (nur die Ausrüstung zählt)');
  });
});

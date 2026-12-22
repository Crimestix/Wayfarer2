/** Talentwahl beim Aufstieg nach dem SRD 5.2.1: jedes Talent, dessen Voraussetzung erfüllt ist. */
import { describe, expect, it } from 'vitest';
import { B } from './build';
import { choiceChanges, deriveCharacter, type ChoiceState } from './character';
import { mergeEntries, type CharEntries } from './charDoc';
import { reviveRulesIndex } from './rulesClient';
import { buildRulesPackage, rulesLookup } from './rulesPackage';
import { stampChanges, type CharChanges } from './sheet';
import { SRD_CATEGORIES, srdPageId, type SrdStructure } from './srdFormat';
import { planSrdImport, type SrdSnapshot } from './srdImport';

const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (name: string): unknown => files[`../../content/srd-5.2.1/de/${name}.json`];
const snapshot = Object.fromEntries(SRD_CATEGORIES.map((c) => [c, byName(c)])) as SrdSnapshot;
const SRD = rulesLookup(reviveRulesIndex(JSON.parse(JSON.stringify(buildRulesPackage(planSrdImport(snapshot, byName('structure') as SrdStructure, [], [], 1000).pages, { now: 0 }).index)))!.pages);

let t = 0;
const apply = (e: CharEntries, ...all: CharChanges[]): CharEntries => all.reduce((x, ch) => mergeEntries(x, stampChanges(ch, { at: ++t, n: 0, by: 'g' })).merged, e);
const hero = (cls: string, level: number): CharEntries => {
  const ch: CharChanges = {};
  for (let i = 1; i <= level; i++) ch[B.level(i)] = { cls: srdPageId(`srd-5.2.1:classes:${cls}`), hp: i === 1 ? null : 5 };
  for (const k of ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const) ch[B.abilityBase(k)] = 14;
  return apply({}, ch);
};
const featPick = (e: CharEntries, level: number): ChoiceState => {
  const c = deriveCharacter(SRD, e).choices.find((x) => x.choice.from.from === 'pages' && x.choice.from.variant === 'feat' && !x.choice.from.featCategory && x.level === level);
  if (!c) throw new Error('keine Talentwahl');
  return c;
};
const groups = (c: ChoiceState) => [...new Set(c.options.map((o) => o.group))];
const names = (c: ChoiceState) => c.options.map((o) => o.label);

describe('Talent beim Aufstieg', () => {
  it('Stufe 4: allgemeine zuerst, dann Herkunftstalente; Kampfstile nur mit dem Merkmal', () => {
    const wizard = featPick(hero('wizard', 4), 4);
    expect(groups(wizard)).toEqual(['Allgemeine Talente', 'Herkunftstalente']);
    expect(names(wizard)).toEqual(expect.arrayContaining(['Attributswerterhöhung', 'Wachsam']));
    expect(groups(featPick(hero('fighter', 4), 4))).toEqual(['Allgemeine Talente', 'Herkunftstalente', 'Kampfstile']);
    expect(groups(featPick(hero('paladin', 4), 4))).toContain('Kampfstile');
  });

  it('ein gewähltes Herkunftstalent zählt; Epische Gaben ab 19 zuerst, andere Talente bleiben möglich', () => {
    let e = hero('wizard', 4);
    const alert = featPick(e, 4).options.find((o) => o.label === 'Wachsam')!;
    e = apply(e, choiceChanges(featPick(e, 4).path, [alert.id]));
    expect(deriveCharacter(SRD, e).features.map((f) => f.page)).toContain(alert.id);
    expect(groups(featPick(hero('wizard', 19), 19))).toEqual(['Epische Gaben', 'Allgemeine Talente', 'Herkunftstalente']);
  });

  it('Paladin und Waldläufer wählen ihren Kampfstil', () => {
    for (const c of ['paladin', 'ranger']) {
      const e = hero(c, 2);
      const style = deriveCharacter(SRD, e).choices.find((x) => /fighting-style/.test(x.path))!;
      expect(style.options.length, c).toBeGreaterThan(0);
    }
  });
});

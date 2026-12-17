/**
 * Ableitung eingefügter Talente (Testbericht WW-01, WW-07): TP je Stufe, Attribut mit Rettungswurf-Übung, Zauber
 * mit Attribut aus der Wahl, Zauber aller Klassen nach Schule, Anzahl nach Übungsbonus. Erfundene Testwelt.
 */
import { describe, expect, it } from 'vitest';
import { B } from './build';
import { mergeEntries, type CharEntries } from './charDoc';
import { choicesAt, deriveCharacter, type Derived } from './character';
import { FULL_WORLD, LEUCHTTURM, STURMRUFER, WACHSAM } from './__fixtures__/rulesWorld';
import type { RuleBlock } from './ruleBlocks';
import { rulesLookup, type RulesPage } from './rulesPackage';
import { stampChanges, type CharChanges } from './sheet';

let t = 0;
function apply(e: CharEntries, ...all: CharChanges[]): CharEntries {
  for (const changes of all) e = mergeEntries(e, stampChanges(changes, { at: ++t, n: 0, by: 'g1' })).merged;
  return e;
}

/** Testwelt: das Talent des Hintergrunds Leuchtturmwärter wird durch `feat` ersetzt; dazu Zauber anderer Klassen. */
function world(feat: RuleBlock) {
  const extra: RulesPage[] = [
    { id: 'tw-fremd-schau', title: 'Fernschau', icon: 'file', parentId: null, order: 0, area: 'spells', kindIds: [], rules: [], levels: null, spell: { level: 1, classes: ['tw-andere-klasse'], school: 'Erkenntnismagie' } },
    { id: 'tw-fremd-ritual', title: 'Stilles Ritual', icon: 'file', parentId: null, order: 0, area: 'spells', kindIds: [], rules: [], levels: null, spell: { level: 1, classes: ['tw-andere-klasse'], school: 'Bannmagie', ritual: true } },
    { id: 'tw-fremd-feuer', title: 'Funkenregen', icon: 'file', parentId: null, order: 0, area: 'spells', kindIds: [], rules: [], levels: null, spell: { level: 1, classes: ['tw-andere-klasse'], school: 'Hervorrufungsmagie' } },
  ];
  return rulesLookup([...FULL_WORLD.map((p) => (p.id === WACHSAM ? { ...p, rules: [{ id: `${WACHSAM}-rule`, rule: feat }] } : p)), ...extra]);
}

const feat = (r: Partial<Extract<RuleBlock, { variant: 'feat' }>>): RuleBlock => ({ variant: 'feat', category: 'origin', prerequisite: '', repeatable: false, choices: [], effects: [], ...r });

/** Figur mit Hintergrund Leuchtturmwärter auf `n` Stufen Sturmrufer, Kon 14. */
function figure(n: number): CharEntries {
  const ch: CharChanges = { [B.background]: LEUCHTTURM, [B.abilityBase('con')]: 14, [B.abilityBase('wis')]: 15, [B.abilityBase('int')]: 12, [B.abilityBase('cha')]: 10 };
  for (let i = 1; i <= n; i++) ch[B.level(i)] = { cls: STURMRUFER, hp: i === 1 ? null : 5 };
  return apply({}, ch);
}

const pathOf = (d: Derived, choiceId: string) => {
  const all = choicesAt(d, WACHSAM, choiceId, 1);
  if (all.length !== 1) throw new Error(`Wahl ${choiceId}: ${all.length} Male`);
  return all[0]!;
};

describe('Talent: TP je Stufe (WW-01)', () => {
  const rules = world(feat({ effects: [{ t: 'hpPerLevel', amount: 2 }] }));
  const plain = world(feat({}));

  it('Stufe 3: +6, Stufe 20: +40; zweimal abgeleitet gleich', () => {
    const e3 = figure(3);
    expect(deriveCharacter(rules, e3).hp.max - deriveCharacter(plain, e3).hp.max).toBe(6);
    expect(deriveCharacter(rules, e3).hp.max).toBe(deriveCharacter(rules, e3).hp.max);
    const e20 = figure(20);
    expect(deriveCharacter(rules, e20).hp.max - deriveCharacter(plain, e20).hp.max).toBe(40);
  });
});

describe('Talent: Attribut mit Rettungswurf-Übung', () => {
  const rules = world(feat({ choices: [{ id: 'ability', label: 'Attributswert', count: 1, from: { from: 'abilities', amount: 1, max: 20, saveProf: true } }] }));

  it('gewähltes Attribut +1 und Rettungswurf geübt; Wechsel nimmt beides mit', () => {
    const e = figure(1);
    const c = pathOf(deriveCharacter(rules, e), 'ability');
    expect(c.options.find((o) => o.id === 'int')?.hint).toBeUndefined();
    const wis = deriveCharacter(rules, apply(e, { [c.path]: ['int'] }));
    expect(wis.abilities.int.total).toBe(13);
    expect(wis.proficiencies.saves).toContain('int');
    const cha = deriveCharacter(rules, apply(e, { [c.path]: ['int'] }, { [c.path]: ['cha'] }));
    expect(cha.abilities.int.total).toBe(12);
    expect(cha.proficiencies.saves).not.toContain('int');
    expect(cha.proficiencies.saves).toContain('cha');
  });

  it('schon geübter Rettungswurf: nur ein Hinweis an der Möglichkeit', () => {
    const c = pathOf(deriveCharacter(rules, figure(1)), 'ability');
    // Sturmrufer übt Ges und Wei.
    expect(c.options.find((o) => o.id === 'wis')?.hint).toMatch(/Rettungswurf schon geübt/);
  });
});

describe('Talent: Zauber mit Attribut aus der Wahl, alle Klassen, Schulen, Anzahl nach ÜB', () => {
  const rules = world(
    feat({
      choices: [
        { id: 'ability', label: 'Attributswert', count: 1, from: { from: 'abilities', only: ['int', 'wis', 'cha'], amount: 1, max: 20 } },
        { id: 'spells', label: 'Zauber', count: 1, from: { from: 'spells', minLevel: 1, maxLevel: 1, mode: 'prepared', anyClass: true, schools: ['Erkenntnismagie'], uses: 'u1b', abilityChoice: 'ability' } },
        { id: 'rituals', label: 'Rituale', count: { pb: true }, from: { from: 'spells', minLevel: 1, maxLevel: 1, mode: 'prepared', anyClass: true, ritual: true, abilityChoice: 'ability' } },
      ],
      effects: [
        { t: 'uses', id: 'u1', label: 'Magie', count: 1, rest: 'long' },
        { t: 'spell', spell: 'tw-donnerruf', mode: 'prepared', uses: 'u1', abilityChoice: 'ability' },
        { t: 'uses', id: 'u1b', label: 'Magie (gewählter Zauber)', count: 1, rest: 'long' },
      ],
    }),
  );

  it('Zauberwahl bietet Zauber anderer Klassen nur aus der Schule; Ritualwahl nur Rituale', () => {
    const d = deriveCharacter(rules, figure(1));
    expect(pathOf(d, 'spells').options.map((o) => o.id)).toEqual(['tw-fremd-schau']);
    expect(pathOf(d, 'rituals').options.map((o) => o.id)).toEqual(['tw-fremd-ritual']);
  });

  it('Zauberattribut folgt der Attributswahl; gewählter Zauber hat eigene Nutzung', () => {
    const e = figure(1);
    const d0 = deriveCharacter(rules, e);
    const ab = pathOf(d0, 'ability').path;
    const sp = pathOf(d0, 'spells').path;
    const withCha = deriveCharacter(rules, apply(e, { [ab]: ['cha'], [sp]: ['tw-fremd-schau'] }));
    expect(withCha.spells.find((s) => s.page === 'tw-donnerruf')).toMatchObject({ ability: 'cha', usesId: expect.stringMatching(/#u1$/), always: true });
    expect(withCha.spells.find((s) => s.page === 'tw-fremd-schau')).toMatchObject({ ability: 'cha', usesId: expect.stringMatching(/#u1b$/), always: true });
    const withInt = deriveCharacter(rules, apply(e, { [ab]: ['int'] }));
    expect(withInt.spells.find((s) => s.page === 'tw-donnerruf')?.ability).toBe('int');
    // Noch nicht gewählt: wie bisher (Hintergrund-Talent ohne Klasse: kein Attribut).
    expect(d0.spells.find((s) => s.page === 'tw-donnerruf')?.ability).toBeNull();
  });

  it('Anzahl nach Übungsbonus: Stufe 4 zwei, ab Stufe 5 eine weitere', () => {
    const at4 = deriveCharacter(rules, figure(4)).choices.filter((c) => c.path.includes('/rituals/'));
    expect(at4.map((c) => c.count)).toEqual([2]);
    const at5 = deriveCharacter(rules, figure(5)).choices.filter((c) => c.path.includes('/rituals/'));
    expect(at5.map((c) => c.count)).toEqual([2, 1]);
  });
});

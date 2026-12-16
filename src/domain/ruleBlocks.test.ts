import { describe, expect, it } from 'vitest';
import { isCharPath, type CharEntries } from './charDoc';
import { B, buildView, classLevels, equipItemId, equipItemPrefix, parseBuildPath } from './build';
import { isItemId, SKILLS } from './sheet';
import { duplicateChoiceIds, emptyRule, reviveEffect, reviveRuleBlock, reviveRuleBlockData, SKILL_KEYS } from './ruleBlocks';
import { RULES_WORLD, STURMRUFER } from './__fixtures__/rulesWorld';
import { rulesLookup } from './rulesPackage';

const s = { at: 1, n: 0, by: 'a' };

describe('Regelbausteine', () => {
  it('18 Fertigkeiten wie im Bogen', () => {
    expect(SKILL_KEYS).toHaveLength(18);
    expect(SKILL_KEYS).toEqual(SKILLS.map((x) => x.key));
  });

  it('jede Variante lässt sich leer anlegen und unverändert wiederbeleben', () => {
    for (const v of ['class', 'subclass', 'species', 'background', 'feat', 'feature'] as const) {
      expect(reviveRuleBlock(emptyRule(v))).toEqual(emptyRule(v));
    }
  });

  it('Bausteine der Testwelt überstehen das Wiederbeleben', () => {
    for (const p of RULES_WORLD) for (const r of p.rules) expect(reviveRuleBlock(JSON.parse(JSON.stringify(r.rule))), `${p.id}/${r.id}`).toEqual(r.rule);
  });

  it('Unbekanntes bleibt unter rest erhalten, Falsches wird repariert', () => {
    const r = reviveRuleBlock({ variant: 'feature', levels: [3, 0, 3, 'x'], effects: [{ t: 'neu', x: 1 }, { t: 'note', text: 'Hallo' }], choices: [{ id: 'bad id!' }] });
    expect(r).toEqual({ variant: 'feature', levels: [3], effects: [{ t: 'note', text: 'Hallo' }], choices: [], rest: { effects: [{ t: 'neu', x: 1 }], choices: [{ id: 'bad id!' }] } });
    // Ein zweites Wiederbeleben verliert nichts und verdoppelt nichts.
    expect(reviveRuleBlock(r)).toEqual(r);
  });

  it('Block-Daten nur mit Art, Kennung und Variante', () => {
    expect(reviveRuleBlockData({ kind: 'rule', id: 'x', rule: { variant: 'subclass' } })).toEqual({ kind: 'rule', id: 'x', rule: emptyRule('subclass') });
    expect(reviveRuleBlockData({ kind: 'rule', id: 'x', rule: { variant: 'nope' } })).toBeNull();
    expect(reviveRuleBlockData({ kind: 'stats', id: 'x' })).toBeNull();
  });

  it('doppelte Kennungen von Wahlen auf einer Seite werden gemeldet', () => {
    const a = { ...emptyRule('feature'), choices: [{ id: 'c', label: '', count: 1, from: { from: 'skills' as const } }] };
    expect(duplicateChoiceIds([a, a])).toEqual(['c']);
  });
});

describe('Pfade des Charakterbaus', () => {
  const longPage = 'srd521-classes-barbarian--path-of-the-world-tree--branches-of-the-tree';
  it('passen in die Gestalt, die der Dienst prüft', () => {
    for (const p of [B.level(1), B.level(20), B.subclass(longPage), B.species, B.background, B.abilityMethod, B.abilityBase('str'), B.abilityBonus('cha'), B.abilityRolls, B.choice(longPage, 'skills', 1), B.choice('_base', 'languages', 1), B.equip(longPage), B.built]) {
      expect(isCharPath(p), p).toBe(true);
    }
  });

  it('werden gelesen, wie sie geschrieben werden', () => {
    expect(parseBuildPath(B.choice('x', 'skills', 4))).toEqual({ kind: 'choice', source: 'x', choice: 'skills', level: 4 });
    expect(parseBuildPath(B.abilityBonus('dex'))).toEqual({ kind: 'abilityBonus', ability: 'dex' });
    expect(parseBuildPath('lvl/0')).toBeNull();
    expect(parseBuildPath('v/srd521-f-str')).toBeNull();
  });

  it('Stufen lückenlos ab 1; Klassenstufen gezählt', () => {
    const e: CharEntries = {
      [B.level(1)]: { v: { cls: STURMRUFER, hp: null }, s },
      [B.level(2)]: { v: { cls: STURMRUFER, hp: 5 }, s },
      [B.level(4)]: { v: { cls: STURMRUFER, hp: 3 }, s },
      [B.choice(STURMRUFER, 'skills', 1)]: { v: ['nature', 'survival'], s },
      [B.species]: { v: null, s },
    };
    const v = buildView(e);
    expect(v.levels).toEqual([{ cls: STURMRUFER, hp: null }, { cls: STURMRUFER, hp: 5 }]);
    expect(classLevels(v)).toEqual([{ cls: STURMRUFER, level: 2 }]);
    expect(v.choices[B.choice(STURMRUFER, 'skills', 1)]).toEqual(['nature', 'survival']);
    expect(v.species).toBeNull();
  });

  it('Gegenstände der Startausrüstung haben feste, gültige Kennungen', () => {
    const id = equipItemId(longPage, 12);
    expect(isItemId(id)).toBe(true);
    expect(equipItemId(longPage, 12)).toBe(id);
    expect(id.startsWith(equipItemPrefix(longPage))).toBe(true);
    expect(equipItemPrefix('a')).not.toBe(equipItemPrefix('b'));
  });
});

describe('Testwelt', () => {
  it('Verzeichnis lässt sich nachschlagen', () => {
    const r = rulesLookup(RULES_WORLD);
    expect(r.withVariant('class').map((p) => p.title)).toEqual(['Sturmrufer']);
    expect(r.children(STURMRUFER).map((p) => p.title)).toEqual(['Sturmzeichen', 'Himmelsgabe', 'Sturmauge', 'Attributswerterhöhung', 'Zirkel des Hagels']);
  });
});

describe('Wirkungen fürs Spielen', () => {
  it('Nutzungen: Kennung Pflicht, Anzahl Zahl/Spalte/Attribut/ÜB, Rast und Teilrückgabe', () => {
    expect(reviveEffect({ t: 'uses', id: 'rage', label: 'Kampfrausch', count: { column: 'c-rages' }, rest: 'long', shortRegain: 1 })).toEqual({ t: 'uses', id: 'rage', label: 'Kampfrausch', count: { column: 'c-rages' }, rest: 'long', shortRegain: 1 });
    expect(reviveEffect({ t: 'uses', id: 'x', count: { ability: 'cha' }, rest: 'short' })).toEqual({ t: 'uses', id: 'x', count: { ability: 'cha' }, rest: 'short' });
    expect(reviveEffect({ t: 'uses', id: 'x', count: { pb: true } })).toEqual({ t: 'uses', id: 'x', count: { pb: true }, rest: 'long' });
    expect(reviveEffect({ t: 'uses', id: 'x', count: { perLevel: 5 } })).toEqual({ t: 'uses', id: 'x', count: { perLevel: 5 }, rest: 'long' });
    expect(reviveEffect({ t: 'uses', id: 'x', count: { perLevel: 0 } })).toEqual({ t: 'uses', id: 'x', count: 1, rest: 'long' });
    expect(reviveEffect({ t: 'uses', id: 'x', count: 'viele', shortRegain: 0 })).toEqual({ t: 'uses', id: 'x', count: 1, rest: 'long' });
    expect(reviveEffect({ t: 'uses', id: 'kein gültiger name!', count: 1 })).toBeNull();
    expect(reviveEffect({ t: 'uses', count: 1 })).toBeNull();
  });

  it('Aktion, Rettungswurf-Hinweis, Angriff, Angriffe je Aktion, Zustandsimmunität, Anfälligkeit', () => {
    expect(reviveEffect({ t: 'action' })).toEqual({ t: 'action', activation: 'action' });
    expect(reviveEffect({ t: 'action', activation: 'reaction', uses: 'x' })).toEqual({ t: 'action', activation: 'reaction', uses: 'x' });
    expect(reviveEffect({ t: 'saveNote', abilities: ['dex', 'nope'], text: 'Vorteil' })).toMatchObject({ t: 'saveNote', abilities: ['dex'], text: 'Vorteil' });
    expect(reviveEffect({ t: 'saveNote', abilities: 'all', text: '+2' })).toMatchObject({ abilities: 'all' });
    expect(reviveEffect({ t: 'attack', name: 'Klauen', ability: 'best', damage: '1W6 Hieb', range: '1,5 m' })).toMatchObject({ t: 'attack', ability: 'best' });
    expect(reviveEffect({ t: 'extraAttack', count: 3 })).toEqual({ t: 'extraAttack', count: 3 });
    expect(reviveEffect({ t: 'extraAttack', count: 0 })).toBeNull();
    expect(reviveEffect({ t: 'conditionImmune', conditions: ['charmed', 'x'] })).toEqual({ t: 'conditionImmune', conditions: ['charmed'] });
    expect(reviveEffect({ t: 'resist', damage: ['fire'], vulnerable: true })).toMatchObject({ t: 'resist', damage: ['fire'], vulnerable: true });
  });
});

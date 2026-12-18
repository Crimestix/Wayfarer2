import { describe, expect, it } from 'vitest';
import { isCharPath, type CharEntries } from './charDoc';
import { B, buildView, classLevels, discardOrphanChanges, equipItemId, equipItemPrefix, parseBuildPath } from './build';
import { isItemId, SKILLS } from './sheet';
import { choiceIds, type RuleBlock, duplicateChoiceIds, emptyRule, optionPrereq, reviveEffect, reviveRuleBlock, reviveRuleBlockData, SKILL_KEYS } from './ruleBlocks';
import { DORNENPFAD, LEVEL_PAGES, RULES_WORLD, STURMRUFER } from './__fixtures__/rulesWorld';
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

  it('unbekannte Felder des Bausteins (neuere Fassung) bleiben unter rest.extra und kommen zurück, wenn bekannt', () => {
    const r = reviveRuleBlock({ variant: 'class', hitDie: 10, zukunft: { a: 1 } });
    expect(r?.rest).toEqual({ extra: { zukunft: { a: 1 } } });
    expect(reviveRuleBlock(JSON.parse(JSON.stringify(r)))).toEqual(r);
    // Eine ältere Fassung hob „multiclass“ als unbekannt auf: diese kennt es und liest es zurück.
    const back = reviveRuleBlock({ variant: 'class', rest: { extra: { multiclass: { requires: ['str'], minimum: 13, effects: [], choices: [] }, zukunft: 1 } } });
    expect(back && back.variant === 'class' ? back.multiclass?.requires : null).toEqual(['str']);
    expect(back?.rest).toEqual({ extra: { zukunft: 1 } });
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
    expect(reviveEffect({ t: 'uses', id: 'x', count: { perLevel: 1, plus: 1 } })).toEqual({ t: 'uses', id: 'x', count: { perLevel: 1, plus: 1 }, rest: 'long' });
    expect(reviveEffect({ t: 'uses', id: 'x', count: { perLevel: 5, plus: 0 } })).toEqual({ t: 'uses', id: 'x', count: { perLevel: 5 }, rest: 'long' });
    expect(reviveEffect({ t: 'uses', id: 'x', count: { perLevel: 5, plus: 'viel' } })).toEqual({ t: 'uses', id: 'x', count: { perLevel: 5 }, rest: 'long' });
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

describe('Bei Klassenkombination (MulticlassRule)', () => {
  it('Klassen mit „Bei Klassenkombination“ überstehen das Wiederbeleben', () => {
    for (const p of LEVEL_PAGES) for (const r of p.rules) expect(reviveRuleBlock(JSON.parse(JSON.stringify(r.rule))), `${p.id}/${r.id}`).toEqual(r.rule);
  });

  it('Fehlendes wird ergänzt, Unlesbares bleibt unter rest.multiclass', () => {
    const r = reviveRuleBlock({ variant: 'class', multiclass: { requires: ['str', 'xyz'], minimum: 0, effects: [{ t: 'neu' }, { t: 'prof', what: 'armor', ids: ['light'] }], choices: [{ id: 'bad id!' }] } });
    expect(r && r.variant === 'class' ? r.multiclass : null).toEqual({ requires: ['str'], requiresAny: false, minimum: 13, effects: [{ t: 'prof', what: 'armor', ids: ['light'] }], choices: [] });
    expect(r?.rest).toEqual({ multiclass: { effects: [{ t: 'neu' }], choices: [{ id: 'bad id!' }] } });
    const again = reviveRuleBlock(JSON.parse(JSON.stringify(r)));
    expect(again?.rest).toEqual(r?.rest);
    expect(reviveRuleBlock({ variant: 'class' })).toEqual(emptyRule('class'));
  });

  it('Wahlen der Klassenkombination zählen bei den Kennungen der Seite mit', () => {
    const rule = LEVEL_PAGES.find((p) => p.id === DORNENPFAD)!.rules[0]!.rule;
    expect(choiceIds(rule)).toEqual(['skills', 'mc-skills']);
  });
});

describe('Alte Wahlen verwerfen (discardOrphanChanges)', () => {
  it('nur verwaiste choice/* werden Grabsteine; Unterklasse und Ausrüstung bleiben', () => {
    const e: CharEntries = {
      'choice/a/x/1': { v: ['history'], s },
      'choice/a/y/1': { v: null, s },
      'sub/a': { v: 'b', s },
      'choice/a/z/1': { v: ['arcana'], s },
    };
    const d = { orphaned: [{ path: 'choice/a/x/1' }, { path: 'choice/a/y/1' }, { path: 'sub/a' }, { path: 'equip/a' }] };
    expect(discardOrphanChanges(e, d)).toEqual({ 'choice/a/x/1': null });
  });
});

describe('Heilwirkung an einer Aktion', () => {
  const act = (heal: unknown) => reviveEffect({ t: 'action', activation: 'bonus', uses: 'atem', heal });
  it('liest die drei Arten', () => {
    expect(act({ mode: 'roll', dice: '1w10', bonus: { classLevel: true } })).toEqual({ t: 'action', activation: 'bonus', uses: 'atem', heal: { mode: 'roll', dice: '1W10', bonus: { classLevel: true } } });
    expect(act({ mode: 'roll', dice: '2d8', bonus: 3, cost: 2 })).toMatchObject({ heal: { mode: 'roll', dice: '2W8', bonus: 3, cost: 2 } });
    expect(act({ mode: 'roll', dice: '1W6', bonus: { ability: 'wis' } })).toMatchObject({ heal: { mode: 'roll', dice: '1W6', bonus: { ability: 'wis' } } });
    expect(act({ mode: 'points', cure: { conditions: ['poisoned', 'poisoned'], cost: 5 } })).toMatchObject({ heal: { mode: 'points', cure: { conditions: ['poisoned'], cost: 5 } } });
    expect(act({ mode: 'points' })).toMatchObject({ heal: { mode: 'points' } });
    expect(act({ mode: 'dice', sides: 6, perUse: { ability: 'cha' } })).toMatchObject({ heal: { mode: 'dice', sides: 6, perUse: { ability: 'cha' } } });
    expect(act({ mode: 'dice', sides: 8, perUse: 3 })).toMatchObject({ heal: { mode: 'dice', sides: 8, perUse: 3 } });
  });
  it('Kaputtes fällt weg, die Aktion bleibt', () => {
    const plain = { t: 'action', activation: 'bonus', uses: 'atem' };
    expect(act({ mode: 'roll', dice: '' })).toEqual(plain);
    expect(act({ mode: 'roll', dice: '1W1' })).toEqual(plain);
    expect(act({ mode: 'dice', sides: 1 })).toEqual(plain);
    expect(act({ mode: 'zaubern' })).toEqual(plain);
    expect(act('heilen')).toEqual(plain);
    // Unbekannter Zustand: die Heilung bleibt, nur das Entfernen fällt weg.
    expect(act({ mode: 'points', cure: { conditions: ['müde'], cost: 5 } })).toEqual({ ...plain, heal: { mode: 'points' } });
    expect(act({ mode: 'dice', sides: 6, perUse: 'viele' })).toEqual({ ...plain, heal: { mode: 'dice', sides: 6 } });
  });
});

describe('Voraussetzungen einer Möglichkeit', () => {
  it('Hin und zurück mit minLevel und requires', () => {
    const rule: RuleBlock = { variant: 'feature', levels: [1], effects: [], choices: [{ id: 'x', label: 'X', count: 1, from: { from: 'list', options: [{ id: 'a', label: 'A', effects: [], minLevel: 7, requires: ['b'] }, { id: 'b', label: 'B', effects: [] }] } }] };
    expect(reviveRuleBlock(JSON.parse(JSON.stringify(rule)))).toEqual(rule);
  });
  it('aus dem Text: deutsch und englisch', () => {
    const options = [{ id: 'klinge', label: 'Pakt der Klinge' }, { id: 'ember', label: 'Ember Pact' }];
    expect(optionPrereq({ id: 'x', text: 'Voraussetzung: Ab 5. Hexenmeisterstufe, Anrufung Pakt der Klinge' }, options)).toEqual({ minLevel: 5, requires: ['klinge'], requiresOther: [] });
    expect(optionPrereq({ id: 'y', text: 'Prerequisite: Level 7+ Runecaller, Ember Pact Invocation' }, options)).toEqual({ minLevel: 7, requires: ['ember'], requiresOther: [] });
    expect(optionPrereq({ id: 'z', text: 'Ein Hinweis ohne Voraussetzung, Stufe 5.' }, options)).toEqual({ minLevel: null, requires: [], requiresOther: [] });
  });
});

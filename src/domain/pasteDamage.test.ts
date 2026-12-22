/**
 * Einfüge-Import, Teil Schaden: zusätzlicher Schaden mit Stufen und Bedingung, kritischer Bereich, Boni auf Zauber,
 * Einstimmungen, Mindestwurf, waffenloser Angriff – und dieselben Wirkungen beim Nachbessern. Nur erfundene Namen und Sätze.
 */
import { describe, expect, it } from 'vitest';
import { newPage } from './pages';
import { mergeFeatureAdditive } from './pasteRepair';
import { inferRules, optionsOfPart } from './pasteRules';
import { reviveRuleBlock, type Choice, type Effect, type FeatureRule } from './ruleBlocks';
import type { PasteBlock, PasteEntry, PasteInline, PasteLang, PastePart } from './pasteTypes';
import type { DocNode, Page } from './types';

type Piece = string | PasteInline;
const P = (...c: Piece[]): PasteBlock => ({ type: 'p', c: c.map((x) => (typeof x === 'string' ? { text: x } : x)) });
const B = (text: string): PasteInline => ({ text, b: true });
const part = (name: string, level: number, blocks: PasteBlock[]): PastePart => ({ name, level, style: 'heading', blocks });
const entry = (parts: PastePart[], lang: PasteLang = 'en'): PasteEntry => ({ key: 'e0', kind: 'subclass', kindSure: 'sure', title: 'Path of the Glass Heron', lang, parentName: null, hints: [], intro: [], parts, blocks: [] });
const ruleOf = (parts: PastePart[], i = 0, lang: PasteLang = 'en', pages?: readonly Page[]): FeatureRule => {
  const r = inferRules(entry(parts, lang), pages).parts.find((p) => p.part === i)?.rule.rule;
  if (r && r.variant !== 'feature') throw new Error('kein Merkmal');
  return r ?? { variant: 'feature', choices: [], effects: [], levels: [1] };
};
const effectsOf = (lang: PasteLang, ...blocks: PasteBlock[]): Effect[] => {
  const rule = ruleOf([part('Glass Beak', 3, blocks)], 0, lang);
  expect(reviveRuleBlock(JSON.parse(JSON.stringify(rule)))).toEqual(rule);
  return rule.effects;
};
const only = (list: readonly Effect[], ...kinds: Effect['t'][]): Effect[] => list.filter((e) => kinds.includes(e.t));
const extra = (...blocks: PasteBlock[]): Effect[] => only(effectsOf('en', ...blocks), 'extraDamage');

describe('Zusätzlicher Schaden', () => {
  it('Würfel plus halbe Klassenstufe, einmal pro Zug im Kampfrausch, Schadensart im Folgesatz', () => {
    expect(extra(P('On each of your turns, the first target you hit with a weapon while your Rage is active takes extra damage equal to 1d8 plus half your Barbarian level (round down). The extra damage is Cold or Thunder, as the sky above you sounds.'))).toEqual([
      { t: 'extraDamage', on: 'weapon', dice: '1W8', amount: { halfClassLevel: true }, damage: ['cold', 'thunder'], label: 'Glass Beak', note: 'einmal pro Zug, im Kampfrausch' },
    ]);
  });
  it('Stufen aus dem nächsten Absatz und aus Klammern', () => {
    expect(extra(P('Once per turn, when you hit a creature with a weapon, you can deal an extra 1d4 Acid damage to it.'), P('When you reach Ranger level 11, the extra damage increases to 1d6.'))).toEqual([
      { t: 'extraDamage', on: 'weapon', dice: '1W4', damage: ['acid'], label: 'Glass Beak', note: 'einmal pro Zug' },
      { t: 'extraDamage', on: 'weapon', dice: '1W6', damage: ['acid'], label: 'Glass Beak', note: 'einmal pro Zug', level: 11 },
    ]);
    expect(extra(P('Once per turn, when you hit a creature with a weapon, you can deal an extra 1d6 Acid damage to it. This damage increases by 1d6 when you reach Fighter levels 9 (2d6) and 16 (3d6).')).map((e) => (e.t === 'extraDamage' ? [e.dice, e.level] : null))).toEqual([['1W6', undefined], ['2W6', 9], ['3W6', 16]]);
  });
  it('Schwere Waffen: der Zusatz gilt nur für Waffen mit der Eigenschaft Schwer', () => {
    const e = extra(P('When you hit a creature with a weapon that has the Heavy property as part of the Attack action on your turn, you can cause the weapon to deal extra damage to the target. The extra damage equals your Proficiency Bonus.'));
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ t: 'extraDamage', on: 'heavy' });
  });
  it('Nur zeitweise oder mit Vorrat: nie ohne Bedingung', () => {
    const e = extra(P('When you take the Attack action, you can kindle one Melee weapon. For 10 minutes, you deal extra Fire damage equal to your Charisma modifier whenever you hit a target with that weapon.'));
    expect(e).toEqual([{ t: 'extraDamage', on: 'weapon', amount: { ability: 'cha' }, damage: ['fire'], label: 'Glass Beak', note: 'nur zeitweise' }]);
  });
  it('Fette Vorteile tragen ihren eigenen Namen; die Bedingung der Einleitung gilt', () => {
    expect(extra(P('While your Heron Form is active, you gain the following benefits.'), P(B('Sharp Wing.'), ' Once on each of your turns, when you hit a creature with a weapon, you can deal an extra 1d6 damage to it.'))).toEqual([
      { t: 'extraDamage', on: 'weapon', dice: '1W6', label: 'Sharp Wing', note: 'einmal pro Zug, solange Heron Form wirkt' },
    ]);
  });
  it('Deutsch: ohne Bedingung zählt er dauerhaft, sonst mit Hinweis', () => {
    const de = (t: string) => only(effectsOf('de', P(t)), 'extraDamage');
    expect(de('Wenn du ein Ziel mit einer Nahkampfwaffe oder einem waffenlosen Angriff triffst, erleidet es zusätzlich 1W6 gleißenden Schaden.')).toEqual([{ t: 'extraDamage', on: 'meleeUnarmed', dice: '1W6', damage: ['radiant'], label: 'Glass Beak' }]);
    expect(de('Wenn du eine Kreatur mit einer Waffe triffst, erleidet sie zusätzlich 1W6 Schaden, sofern das Ziel nicht mehr all seine Trefferpunkte hat. Du kannst das nur einmal pro Zug.')).toMatchObject([{ note: 'einmal pro Zug, Ziel schon verletzt' }]);
  });
  it('Schaden eines Begleiters und des nächsten Treffers anderer ist keiner der Figur', () => {
    expect(extra(P('Whenever the heron hits a creature you marked, the heron deals an extra 1d6 Cold damage.'))).toEqual([]);
    expect(extra(P('When you or an ally hits the marked target, the attack deals extra Cold damage equal to your Cleric level.'))).toEqual([]);
  });
  it('Zähler neben „einmal pro Zug“: Weisheitsmodifikator je Langer Rast', () => {
    const list = effectsOf('en', P(B('Glass Strike.'), ' When you attack a creature and hit it with a weapon, you can deal an extra 2d6 Cold damage. You can use this benefit only once per turn, you can use it a number of times equal to your Wisdom modifier (minimum of once), and you regain all expended uses when you finish a Long Rest.'));
    expect(only(list, 'uses')).toMatchObject([{ t: 'uses', count: { ability: 'wis' }, rest: 'long' }]);
    expect(only(list, 'extraDamage')).toMatchObject([{ dice: '2W6', note: 'einmal pro Zug, kostet eine Nutzung' }]);
  });
});

describe('Kritischer Bereich, Zauber, Einstimmungen, Mindestwurf', () => {
  it('Kritische Treffer ab 19 bzw. 18, deutsch und englisch; gegen ein Ziel nur Hinweis', () => {
    expect(only(effectsOf('en', P('Your attack rolls with weapons can score a Critical Hit on a roll of 19 or 20 on the d20.')), 'critRange')).toEqual([{ t: 'critRange', from: 19 }]);
    expect(only(effectsOf('en', P('Your attack rolls with weapons can now score a Critical Hit on a roll of 18–20 on the d20.')), 'critRange')).toEqual([{ t: 'critRange', from: 18 }]);
    expect(only(effectsOf('de', P('Du erzielst mit Waffenangriffen kritische Treffer, wenn du eine 19 oder eine 20 würfelst.')), 'critRange')).toEqual([{ t: 'critRange', from: 19 }]);
    const cursed = effectsOf('en', P('Any attack roll you make against the cursed target is a Critical Hit on a roll of 19 or 20.'));
    expect(only(cursed, 'critRange')).toEqual([]);
    expect(only(cursed, 'note')).toHaveLength(1);
  });
  it('Schaden mit Zaubertricks, einer Schadensart; Heilbonus je Grad; höchste Würfel', () => {
    expect(only(effectsOf('en', P('Add your Wisdom modifier to the damage you deal with any Cleric cantrip.')), 'spellBonus')).toEqual([{ t: 'spellBonus', to: 'damage', amount: { ability: 'wis' }, cantrips: true, classOnly: true }]);
    expect(only(effectsOf('en', P('Once per turn, when a spell you cast deals Cold damage, you can add your Charisma modifier to that spell’s damage against one of the spell’s targets.')), 'spellBonus')).toEqual([{ t: 'spellBonus', to: 'damage', amount: { ability: 'cha' }, damage: ['cold'] }]);
    expect(only(effectsOf('en', P('When a spell you cast with a spell slot restores Hit Points to a creature, that creature regains additional Hit Points on the turn you cast the spell. The additional Hit Points equal 2 plus the spell slot’s level.')), 'spellBonus')).toEqual([{ t: 'spellBonus', to: 'heal', amount: 2, perGrade: true }]);
    expect(only(effectsOf('en', P('When you would normally roll one or more dice to restore Hit Points to a creature with a spell, don’t roll those dice for the healing; instead use the highest number possible for each die.')), 'spellBonus')).toEqual([{ t: 'spellBonus', to: 'heal', max: true }]);
  });
  it('Zeitweise höherer Zauber-SG trägt seine Bedingung', () => {
    const e = only(effectsOf('en', P('As a Bonus Action, you wake the glass for 1 minute, during which you gain the following benefits.'), P(B('Clear Voice.'), ' The spell save DC of your Sorcerer spells increases by 1.')), 'spellBonus');
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ to: 'dc', amount: 1, classOnly: true });
    expect(e[0]).toHaveProperty('note');
  });
  it('Einstimmungen und Mindestwurf', () => {
    expect(only(effectsOf('en', P('You can attune to up to four magic items at once.')), 'attunement')).toEqual([{ t: 'attunement', max: 4 }]);
    expect(only(effectsOf('en', P('When you roll damage for an attack you make with a Melee weapon that you are holding with two hands, you can treat any 1 or 2 on a damage die as a 3.')), 'damageFloor')).toEqual([{ t: 'damageFloor', min: 3 }]);
  });
  it('„If you already have Darkvision when you gain this feature …“: Zuwachs neben dem Sinn', () => {
    expect(effectsOf('en', P('You gain Darkvision with a range of 60 feet. If you already have Darkvision when you gain this feature, its range increases by 60 feet.'))).toEqual([
      { t: 'sense', sense: 'darkvision', meters: 18 },
      { t: 'senseAdd', sense: 'darkvision', meters: 18 },
    ]);
  });
});

describe('Möglichkeiten aus einem Teil „… Options“', () => {
  const shots = [
    part('Heron Shot', 3, [
      P('You learn two Heron Shot options of your choice (see “Heron Shot Options” below). You can use this feature a number of times equal to your Intelligence modifier (minimum of once), and you regain all expended uses when you finish a Short or Long Rest.'),
      P(B('Heron Shot Die.'), ' Your Heron Shot Die is a d6, which is used by several Heron Shot options. The die becomes a d8 at Fighter level 10 and a d10 at level 15.'),
    ]),
    part('Heron Shot Options', 3, [
      P('The options are presented here in alphabetical order.'),
      P(B('Chill Shot.'), ' The creature you hit takes extra Cold damage equal to two rolls of your Heron Shot Die.'),
      P(B('Loud Shot.'), ' The creature you hit takes extra Thunder damage equal to one roll of your Heron Shot Die and has the Deafened condition until the end of its next turn.'),
      P(B('Seeing Shot.'), ' As a Magic action, you fire at a place you can see.'),
    ]),
  ];
  it('eine Wahl am Merkmal, je Möglichkeit eine Aktion mit Preis; der Würfel wächst; der Teil selbst bleibt leer', () => {
    expect(optionsOfPart(shots[1]!)?.map((o) => o.label)).toEqual(['Chill Shot', 'Loud Shot', 'Seeing Shot']);
    const rule = ruleOf(shots);
    const uses = rule.effects.find((e) => e.t === 'uses');
    const c = rule.choices[0]!;
    expect(c).toMatchObject({ id: 'heron-shot-options', count: 2 });
    expect(c.from.from === 'list' ? c.from.options[0]!.effects : null).toEqual([{ t: 'optionAction', name: 'Chill Shot', activation: 'other', cost: { uses: uses?.t === 'uses' ? uses.id : '', n: 1 }, text: '+2 Würfel Kälte' }]);
    expect(only(rule.effects, 'extraDamage').map((e) => (e.t === 'extraDamage' ? [e.on, e.dice, e.level] : null))).toEqual([['feature', '1W6', undefined], ['feature', '1W8', 10], ['feature', '1W10', 15]]);
    expect(ruleOf(shots, 1).effects).toEqual([]);
  });
  it('Zauber einer genannten Domäne: Wahl mit den Zaubern der Seiten', () => {
    const rule: FeatureRule = { variant: 'feature', choices: [], effects: [{ t: 'spell', spell: 'sp-a', mode: 'prepared', level: 5 }], levels: [3] };
    const page: Page = { ...newPage({ id: 'd-reed', parentId: null, order: 1, now: 1, title: 'Reed Domain', area: 'rules' }), content: { type: 'doc', content: [{ type: 'wwBlock', attrs: { data: { kind: 'rule', id: 'd-reed-rule', rule } } } as unknown as DocNode] } };
    const p = part('Reed Spells', 3, [P('Select one of the following Cleric domains: Reed or Marsh. The Domain Spells of your chosen domain are Warlock spells for you, and you thereafter always have the listed spells prepared.')]);
    const got = ruleOf([p], 0, 'en', [page]).choices[0];
    expect(got?.from.from === 'list' ? got.from.options : null).toEqual([{ id: 'reed', label: 'Reed Domain', effects: rule.effects }, { id: 'marsh', label: 'Marsh', effects: [] }]);
  });
});

describe('Nachbessern', () => {
  const opt = (effects: Effect[]): Choice => ({ id: 'moves', label: 'Moves', count: 1, from: { from: 'list', options: [{ id: 'dive', label: 'Dive', effects }] } });
  it('ergänzt die neuen Wirkungen, füllt leere Möglichkeiten mit dem vorhandenen Zähler – und nur einmal', () => {
    const old: FeatureRule = { variant: 'feature', choices: [opt([])], effects: [{ t: 'uses', id: 'u1', count: 2, rest: 'long', label: 'Moves' }, { t: 'sense', sense: 'darkvision', meters: 18 }], levels: [3] };
    const fresh: FeatureRule = {
      ...old,
      choices: [opt([{ t: 'optionAction', name: 'Dive', activation: 'other', cost: { uses: 'u4', n: 1 } }])],
      effects: [{ t: 'uses', id: 'u4', count: 2, rest: 'long', label: 'Moves' }, { t: 'senseAdd', sense: 'darkvision', meters: 18 }, { t: 'critRange', from: 19 }, { t: 'extraDamage', on: 'weapon', dice: '1W6', label: 'Dive', note: 'einmal pro Zug' }],
    };
    const m = mergeFeatureAdditive(old, fresh, 'Moves')!;
    expect(m.added.effects.map((e) => e.t)).toEqual(['senseAdd', 'critRange', 'extraDamage']);
    expect(m.rule.choices).toEqual([opt([{ t: 'optionAction', name: 'Dive', activation: 'other', cost: { uses: 'u1', n: 1 } }])]);
    expect(mergeFeatureAdditive(m.rule, fresh, 'Moves')).toBeNull();
  });
  it('eine selbst gefüllte Möglichkeit bleibt', () => {
    const own: FeatureRule = { variant: 'feature', choices: [opt([{ t: 'note', text: 'Meins' }])], effects: [], levels: [3] };
    expect(mergeFeatureAdditive(own, { ...own, choices: [opt([{ t: 'critRange', from: 19 }])] }, 'Moves')).toBeNull();
  });
});

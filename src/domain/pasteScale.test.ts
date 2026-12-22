/** Einfügen: Vielfaches und Zuschläge bei Nutzungen, Verbündete, Rüstungsbedingung, „zwei der folgenden“. Erfundene Texte. */
import { describe, expect, it } from 'vitest';
import { inferRules, parseUses } from './pasteRules';
import { planRulesRepair } from './pasteRepair';
import { pasteBlocksToDoc } from './pastePages';
import { newPage } from './pages';
import type { PasteEntry, PasteLang } from './pasteTypes';
import { emptyRule, reviveRuleBlock, reviveRuleBlockData, scaledCount, type FeatureRule, type RuleBlock } from './ruleBlocks';
import { withGone } from './ruleGone';
import { usesCountText } from './ruleForm';
import type { DocNode, Page } from './types';

const count = (s: string, lang: PasteLang = 'en') => parseUses(s, lang)?.count;
const feature = (text: string, lang: PasteLang = 'en') => {
  const entry: PasteEntry = { key: 'e0', kind: 'subclass', kindSure: 'sure', title: 'Laternenwacht', lang, blocks: [], intro: [], parts: [{ name: 'Probe', level: 3, style: 'heading', blocks: [{ type: 'p', c: [{ text }] }] }], parentName: null, hints: [] };
  const inf = inferRules(entry, []);
  return { rule: inf.parts[0]?.rule.rule as FeatureRule | undefined, hints: inf.hints };
};

describe('Nutzungen mit Vielfachem oder Zuschlag', () => {
  it('liest Vielfache des Übungsbonus', () => {
    expect(count('You have a number of these dice equal to twice your Proficiency Bonus, regained when you finish a Long Rest.')).toEqual({ pb: true, times: 2 });
    expect(count('You have a number of dice equal to three times your Proficiency Bonus and regain them on a Long Rest.')).toEqual({ pb: true, times: 3 });
    expect(count('You can use it a number of times equal to half your Proficiency Bonus per Long Rest.')).toEqual({ pb: true, times: 0.5 });
    expect(count('Du kannst es so oft einsetzen, wie dein doppelter Übungsbonus beträgt, pro Langer Rast.', 'de')).toEqual({ pb: true, times: 2 });
  });
  it('liest Zuschläge und lässt Einfaches, wie es ist', () => {
    expect(count('You can use it a number of times equal to 1 plus your Wisdom modifier per Long Rest.')).toEqual({ ability: 'wis', plus: 1 });
    expect(count('Die Anzahl entspricht 1 + deinem Weisheitsmodifikator und kommt nach einer Langen Rast zurück.', 'de')).toEqual({ ability: 'wis', plus: 1 });
    expect(count('You can use it a number of times equal to your Proficiency Bonus per Long Rest.')).toEqual({ pb: true });
    expect(count('You can use this twice per Long Rest.')).toBe(2);
    expect(count('Zweimal pro Langer Rast.', 'de')).toBe(2);
  });
  it('Vielfaches und Zuschlag eines anderen Satzteils ändern die Anzahl nicht', () => {
    expect(count('You glide up to half your Speed, and you can do so a number of times equal to your Proficiency Bonus per Long Rest.')).toEqual({ pb: true });
    expect(count('A number of times equal to your Wisdom modifier per Long Rest, you can dash up to twice your Speed.')).toEqual({ ability: 'wis' });
    expect(count('You shove a creature with a force of 2 plus your Strength modifier, a number of times equal to your Proficiency Bonus per Long Rest.')).toEqual({ pb: true });
    expect(count('The spark deals damage equal to 2 plus your Strength modifier, and you can throw it a number of times equal to your Wisdom modifier per Long Rest.')).toEqual({ ability: 'wis' });
    expect(count('You can use it a number of times equal to your Proficiency Bonus per Long Rest and deal damage equal to twice your Proficiency Bonus.')).toEqual({ pb: true });
    expect(count('Du gleitest bis zur Hälfte deiner Bewegungsrate und kannst das so oft tun, wie dein Übungsbonus beträgt, pro Langer Rast.', 'de')).toEqual({ pb: true });
    expect(count('Du läufst das Doppelte deiner Bewegungsrate, so oft, wie es deinem Weisheitsmodifikator entspricht, pro Langer Rast.', 'de')).toEqual({ ability: 'wis' });
  });
  it('Schaden oder Trefferpunkte sind keine Anzahl', () => {
    expect(count('Once per Long Rest, the spark deals damage equal to 2 plus your Strength modifier.')).toBe(1);
    expect(count('Once per Long Rest, you gain a bonus to the damage roll equal to your Wisdom modifier.')).toBe(1);
    expect(count('Once per Long Rest, you shield a number of friendly creatures equal to 2 plus your Wisdom modifier.')).toBe(1);
    expect(count('Twice per Long Rest, you leap half your Speed and deal damage equal to twice your Proficiency Bonus.')).toBe(2);
    expect(count('Einmal pro Langer Rast erhält das Ziel Trefferpunkte in Höhe von 2 + deinem Weisheitsmodifikator.', 'de')).toBe(1);
  });
  it('die richtigen Formen, auch neben einem fremden Vielfachen', () => {
    expect(count('You move half your Speed, a number of times equal to twice your Proficiency Bonus per Long Rest.')).toEqual({ pb: true, times: 2 });
    expect(count('You can use it a number of times equal to your Wisdom modifier plus 1 per Long Rest.')).toEqual({ ability: 'wis', plus: 1 });
    expect(count('You can use it a number of times equal to 1 plus half your Proficiency Bonus per Long Rest.')).toEqual({ pb: true, times: 0.5, plus: 1 });
    expect(count('Du kannst es so oft einsetzen, wie die Hälfte deines Übungsbonus beträgt, pro Langer Rast.', 'de')).toEqual({ pb: true, times: 0.5 });
    expect(count('Du kannst es so oft einsetzen, wie es deinem halben Übungsbonus entspricht, pro Langer Rast.', 'de')).toEqual({ pb: true, times: 0.5 });
    expect(count('Die Anzahl entspricht dem Doppelten deines Übungsbonus und kommt nach einer Langen Rast zurück.', 'de')).toEqual({ pb: true, times: 2 });
    expect(count('Du kannst es so oft einsetzen, wie dein Weisheitsmodifikator + 1 beträgt, pro Langer Rast.', 'de')).toEqual({ ability: 'wis', plus: 1 });
  });
  it('was der Baustein nicht rechnen kann, wird unsicher', () => {
    expect(parseUses('You can use it a number of times equal to your Proficiency Bonus plus your Wisdom modifier per Long Rest.', 'en')?.sure).toBe('unsure');
    expect(parseUses('You can use it a number of times equal to half your Proficiency Bonus (rounded up) per Long Rest.', 'en')?.sure).toBe('unsure');
  });
  it('rechnet, benennt und übersteht das Speichern', () => {
    expect(scaledCount(3, { times: 0.5 })).toBe(1);
    expect(scaledCount(3, { times: 2, plus: 1 })).toBe(7);
    expect(usesCountText({ pb: true, times: 2 })).toBe('2 × ÜB');
    expect(usesCountText({ pb: true, times: 0.5 })).toBe('halber ÜB');
    expect(usesCountText({ ability: 'wis', plus: 1 })).toBe('Wei-Mod + 1');
    const e = { t: 'uses', id: 'x', count: { pb: true, times: 2 }, rest: 'long' };
    expect(reviveRuleBlock({ variant: 'feature', levels: [3], choices: [], effects: [e] })?.effects).toEqual([e]);
  });
});

describe('Bedingungen und Verbündete', () => {
  it('„keine schwere Rüstung“ heißt nicht „mit Rüstung“ und wird genannt', () => {
    const r = feature('Solange du keine schwere Rüstung trägst, erhältst du einen Bonus von +1 auf deine Rüstungsklasse.', 'de');
    expect(r.rule?.effects).toEqual([{ t: 'acBonus', amount: 1 }]);
    expect(JSON.stringify(r.hints)).toContain('schwerer Rüstung');
  });
  it('was nur Verbündete bekommen, steht nicht auf dem eigenen Bogen', () => {
    expect(feature('Allies within 10 feet of you have Resistance to Fire damage.').rule?.effects ?? []).toEqual([]);
    expect(feature('Each ally in that light gains a +2 bonus to AC.').rule?.effects ?? []).toEqual([]);
    expect(feature('You and your allies have Resistance to Fire damage.').rule?.effects).toEqual([{ t: 'resist', damage: ['fire'] }]);
    expect(feature('You have Resistance to Fire damage.').rule?.effects).toEqual([{ t: 'resist', damage: ['fire'] }]);
  });
  it('„zwei der folgenden Fertigkeiten“', () => {
    const r = feature('Du erhältst Übung in zwei der folgenden Fertigkeiten: Athletik, Akrobatik oder Heimlichkeit.', 'de').rule;
    expect(r?.effects).toEqual([]);
    expect(r?.choices.map((c) => c.count)).toEqual([2]);
  });
});

describe('Auffrischen berichtigt früher falsch Gelesenes', () => {
  const node = (id: string, rule: RuleBlock): DocNode => ({ type: 'wwBlock', attrs: { data: { kind: 'rule', id, rule } } });
  let order = 0;
  const pg = (id: string, parentId: string | null, content: DocNode[]): Page => ({ ...newPage({ id, parentId, order: order++, now: 1, title: id, area: 'rules' }), content: { type: 'doc', content } });
  const world = (effects: FeatureRule['effects'], text: string): Page[] => [
    pg('sub', null, [node('sub-rule', emptyRule('subclass')), { type: 'wwBlock', attrs: { data: { kind: 'levels', id: 'sub-levels', levels: { title: '', first: 3, last: 20, columns: [{ id: 'paste-c-merkmale', name: 'Merkmale', type: 'refs' }], rows: [] } } } }]),
    pg('Schein', 'sub', [node('Schein-rule', { variant: 'feature', levels: [3], choices: [], effects }), ...pasteBlocksToDoc([{ type: 'p', c: [{ text }] }])]),
  ];
  const after = (pages: Page[]) => {
    const it = planRulesRepair(pages, 9).find((x) => x.pageId === 'Schein');
    return it ? reviveRuleBlockData(it.page.content.content?.[0]?.attrs?.['data'])?.rule.effects : undefined;
  };
  it('Vielfaches, Verbündete und Rüstung – eigene Zahlen bleiben', () => {
    const dice = 'You have a number of these dice equal to twice your Proficiency Bonus and regain them when you finish a Long Rest.';
    expect(after(world([{ t: 'uses', id: 'schein', label: 'Schein', count: 2, rest: 'long' }], dice))).toEqual([{ t: 'uses', id: 'schein', label: 'Schein', count: { pb: true, times: 2 }, rest: 'long' }]);
    expect(after(world([{ t: 'uses', id: 'schein', label: 'Schein', count: 5, rest: 'long' }], dice))).toBeUndefined();
    expect(after(world([{ t: 'resist', damage: ['fire'] }], 'Allies within 10 feet of you have Resistance to Fire damage.'))).toEqual([]);
    // Von Hand Entferntes kommt nicht zurück (leiter: „Auffrischen“ nach eigener Löschung).
    const fire = 'You can add your Wisdom modifier to your Initiative rolls.';
    expect(after(world([], fire))).toEqual([{ t: 'initiative', amount: { ability: 'wis' } }]);
    const full: FeatureRule = { variant: 'feature', levels: [3], choices: [], effects: [{ t: 'initiative', amount: { ability: 'wis' } }] };
    const own = world([], fire).map((p) => (p.id === 'Schein' ? { ...p, content: { type: 'doc', content: [node('Schein-rule', withGone(full, { ...full, effects: [] })), ...(p.content.content?.slice(1) ?? [])] } } : p));
    expect(after(own)).toBeUndefined();
    expect(after(world([{ t: 'acBonus', amount: 1, armored: true }], 'Solange du keine schwere Rüstung trägst, erhältst du einen Bonus von +1 auf deine Rüstungsklasse.'))).toEqual([{ t: 'acBonus', amount: 1 }]);
  });
});

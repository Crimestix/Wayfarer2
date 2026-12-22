/** Was der Spielleiter aus einem Baustein nimmt, bringt das Auffrischen nicht zurück. */
import { describe, expect, it } from 'vitest';
import { withGone, withoutGone } from './ruleGone';
import { emptyRule, reviveRuleBlock, type Effect, type RuleBlock } from './ruleBlocks';

const feature = (effects: Effect[], more: Partial<Extract<RuleBlock, { variant: 'feature' }>> = {}): RuleBlock => ({ variant: 'feature', levels: [1], choices: [], effects, ...more });
const fire: Effect = { t: 'resist', damage: ['fire'] };
const cold: Effect = { t: 'sense', sense: 'darkvision', meters: 18 };

describe('Entferntes am Regelbaustein', () => {
  it('merkt Entferntes und hält es aus einer frischen Lesung heraus', () => {
    const now = withGone(feature([fire, cold]), feature([cold]));
    expect(now.gone?.length).toBe(1);
    expect(withoutGone(feature([fire, cold]), now).effects).toEqual([cold]);
  });
  it('wieder hinzugefügt gilt es wieder', () => {
    const now = withGone(withGone(feature([fire]), feature([])), feature([fire]));
    expect(now.gone ?? []).toEqual([]);
    expect(withoutGone(feature([fire]), now).effects).toEqual([fire]);
  });
  it('eine Wahl bleibt weg, auch ohne den Baustein sonst zu ändern', () => {
    const choice = { id: 'expertise', label: 'Expertise', count: 1, from: { from: 'skills' as const, expertise: true as const } };
    const now = withGone(feature([], { choices: [choice] }), feature([]));
    expect((withoutGone(feature([], { choices: [choice] }), now) as Extract<RuleBlock, { variant: 'feature' }>).choices).toEqual([]);
  });
  it('eine schlichte Bonusaktion zählt, eine leere neue Zeile nicht', () => {
    const act: Effect = { t: 'action', activation: 'bonus' };
    expect(withoutGone(feature([act]), withGone(feature([act]), feature([]))).effects).toEqual([]);
    expect(withGone(feature([{ t: 'note', text: '' }]), feature([])).gone).toBeUndefined();
  });
  it('übersteht das Speichern', () => {
    const now = withGone(feature([fire]), feature([]));
    expect(reviveRuleBlock(JSON.parse(JSON.stringify(now)))).toEqual(now);
    expect(withGone(emptyRule('feat'), emptyRule('feat')).gone).toBeUndefined();
  });
});
